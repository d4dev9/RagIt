import { InvalidDocumentIdError } from '../../../../domain/documents/document-errors'
import { deleteDocument } from '../../../../application/delete-document'
import { getPostgresPool } from '../../../../infrastructure/database/postgres-pool'
import { PostgresChunkRepository } from '../../../../infrastructure/database/postgres-chunk-repository'
import { PostgresDocumentRepository } from '../../../../infrastructure/database/postgres-document-repository'
import { PostgresJobQueue } from '../../../../infrastructure/database/postgres-job-queue'
import { PostgresSessionRepository } from '../../../../infrastructure/database/postgres-session-repository'
import { createPdfFileStoreFromEnv } from '../../../../infrastructure/storage/pdf-file-store'
import { getOrCreateApiSession } from '../../../../lib/api-session'
import { apiError } from '../../../../lib/api-response'
import { createRequestId, logger } from '../../../../lib/logger'
import { serveDocumentPdf } from '../../../../lib/serve-document-pdf'

interface DocumentRouteContext {
  readonly params: Promise<{ readonly id: string }>
}

export async function GET(
  _request: Request,
  context: DocumentRouteContext
): Promise<Response> {
  const requestId = createRequestId()

  try {
    const { id } = await context.params

    return await serveDocumentPdf(id, requestId)
  } catch {
    return apiError('No se pudo abrir el documento', 'INTERNAL_ERROR', requestId, 500)
  }
}

export async function DELETE(
  _request: Request,
  context: DocumentRouteContext
): Promise<Response> {
  const requestId = createRequestId()

  try {
    const { id } = await context.params
    const pool = getPostgresPool()
    const sessionId = await getOrCreateApiSession(
      new PostgresSessionRepository(pool)
    )
    const removed = await deleteDocument(sessionId, id, {
      documentRepository: new PostgresDocumentRepository(pool),
      chunkRepository: new PostgresChunkRepository(pool),
      jobQueue: new PostgresJobQueue(pool),
      pdfFileStore: createPdfFileStoreFromEnv(),
    })

    if (!removed) {
      return apiError('Documento no encontrado', 'DOCUMENT_NOT_FOUND', requestId, 404)
    }

    return new Response(null, { status: 204 })
  } catch (error) {
    if (error instanceof InvalidDocumentIdError) {
      return apiError('Documento no encontrado', 'DOCUMENT_NOT_FOUND', requestId, 404)
    }

    logger.error({ event: 'document_delete_failed', requestId, error })

    return apiError('No se pudo eliminar el documento', 'INTERNAL_ERROR', requestId, 500)
  }
}
