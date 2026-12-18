import { Pool } from 'pg'
import { processNextJob } from '../src/application/process-job'
import { removeExpiredSessions } from '../src/application/remove-expired-sessions'
import { PostgresChunkRepository } from '../src/infrastructure/database/postgres-chunk-repository'
import { PostgresDocumentRepository } from '../src/infrastructure/database/postgres-document-repository'
import { PostgresJobQueue } from '../src/infrastructure/database/postgres-job-queue'
import { PostgresSessionRepository } from '../src/infrastructure/database/postgres-session-repository'
import { OpenAiCompatibleEmbeddingProvider } from '../src/infrastructure/embeddings/openai-compatible-embedding-provider'
import { createPdfFileStoreFromEnv } from '../src/infrastructure/storage/pdf-file-store'
import { createRequestId, logger } from '../src/lib/logger'

const IDLE_DELAY_MS = 1000
const DEFAULT_CLEANUP_INTERVAL_MS = 60 * 60 * 1000

const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  process.stderr.write('Falta la variable DATABASE_URL\n')
  process.exit(1)
}

const pool = new Pool({ connectionString, max: 4 })

const deps = {
  documentRepository: new PostgresDocumentRepository(pool),
  chunkRepository: new PostgresChunkRepository(pool),
  embeddingProvider: new OpenAiCompatibleEmbeddingProvider(),
  pdfFileStore: createPdfFileStoreFromEnv(),
  jobQueue: new PostgresJobQueue(pool),
}
const sessionRepository = new PostgresSessionRepository(pool)
const cleanupIntervalMs = readCleanupIntervalMs()

function readCleanupIntervalMs(): number {
  const raw = process.env.CLEANUP_INTERVAL_MS

  if (raw === undefined || raw.length === 0) {
    return DEFAULT_CLEANUP_INTERVAL_MS
  }

  const parsed = Number(raw)

  return Number.isFinite(parsed) && parsed >= 0
    ? parsed
    : DEFAULT_CLEANUP_INTERVAL_MS
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function run(): Promise<void> {
  let lastCleanupAt = 0
  let shuttingDown = false

  const requestShutdown = (): void => {
    shuttingDown = true
  }

  process.on('SIGTERM', requestShutdown)
  process.on('SIGINT', requestShutdown)

  while (!shuttingDown) {
    let busy: boolean

    try {
      busy = (await processNextJob(deps)) !== null
    } catch (error) {
      logger.error({
        event: 'ingest_worker_iteration_failed',
        requestId: createRequestId(),
        error,
      })
      busy = false
    }

    if (
      !shuttingDown &&
      cleanupIntervalMs > 0 &&
      Date.now() - lastCleanupAt >= cleanupIntervalMs
    ) {
      lastCleanupAt = Date.now()

      try {
        const result = await removeExpiredSessions(new Date(), {
          ...deps,
          sessionRepository,
        })

        if (result.sessionsRemoved > 0 || result.documentsRemoved > 0) {
          logger.info({
            event: 'expired_sessions_cleaned',
            requestId: createRequestId(),
            sessionsRemoved: result.sessionsRemoved,
            documentsRemoved: result.documentsRemoved,
          })
        }
      } catch (error) {
        logger.error({
          event: 'expired_sessions_cleanup_failed',
          requestId: createRequestId(),
          error,
        })
      }
    }

    if (!busy && !shuttingDown) {
      await wait(IDLE_DELAY_MS)
    }
  }

  await pool.end()
}

await run()
