import type { Pool, PoolClient } from 'pg'
import { DocumentId } from '../../domain/documents/document-id'
import { InvalidDocumentCountError } from '../../domain/documents/document-errors'
import {
  isIngestionFailureCode,
  type IngestionFailureCode,
} from '../../domain/documents/ingestion-failure'
import { DocumentState } from '../../domain/documents/document-status'
import type { DocumentStatus } from '../../domain/documents/document-status'
import type { SessionId } from '../../domain/sessions/session-id'
import type {
  DocumentRecord,
  DocumentRepository,
} from '../../ports/documents/document-repository'

type DocumentRow = {
  id: string
  status: string
  storage_path: string | null
  display_name: string | null
  size_bytes: number
  page_count: number
  created_at: Date
  updated_at: Date
  failure_code?: string | null
}

function toRecord(row: DocumentRow): DocumentRecord {
  const failureCode = row.failure_code

  return {
    id: DocumentId.create(row.id),
    status: DocumentState.from(row.status).status,
    storagePath: row.storage_path,
    displayName: row.display_name ?? 'Documento no disponible',
    sizeBytes: row.size_bytes,
    pageCount: row.page_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(failureCode === null || failureCode === undefined
      ? {}
      : {
          failureCode: isIngestionFailureCode(failureCode)
            ? failureCode
            : ('UNKNOWN' satisfies IngestionFailureCode),
        }),
  }
}

type Queryable = Pool | PoolClient

async function insertDocument(
  queryable: Queryable,
  sessionId: SessionId,
  document: DocumentRecord
): Promise<void> {
  await queryable.query(
    `
      INSERT INTO documents (
        id,
        session_id,
        status,
        storage_path,
        display_name,
        size_bytes,
        page_count,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (id) DO UPDATE
      SET status = EXCLUDED.status,
          storage_path = EXCLUDED.storage_path,
          display_name = EXCLUDED.display_name,
          size_bytes = EXCLUDED.size_bytes,
          page_count = EXCLUDED.page_count,
          updated_at = EXCLUDED.updated_at
      WHERE documents.session_id = EXCLUDED.session_id
    `,
    [
      document.id.toString(),
      sessionId.toString(),
      document.status,
      document.storagePath,
      document.displayName,
      document.sizeBytes,
      document.pageCount,
      document.createdAt,
      document.updatedAt,
    ]
  )
}

export class PostgresDocumentRepository implements DocumentRepository {
  constructor(private readonly pool: Pool) {}

  async save(sessionId: SessionId, document: DocumentRecord): Promise<void> {
    await insertDocument(this.pool, sessionId, document)
  }

  async saveIfBelowQuota(
    sessionId: SessionId,
    document: DocumentRecord,
    maxDocuments: number
  ): Promise<boolean> {
    if (!Number.isInteger(maxDocuments) || maxDocuments < 1) {
      throw new InvalidDocumentCountError()
    }

    const client = await this.pool.connect()

    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
        sessionId.toString(),
      ])
      const result = await client.query<{ count: number }>(
        `
          SELECT COUNT(*)::int AS count
          FROM documents
          WHERE session_id = $1
        `,
        [sessionId.toString()]
      )
      const current = result.rows[0]?.count ?? 0

      if (current >= maxDocuments) {
        await client.query('ROLLBACK')

        return false
      }

      await insertDocument(client, sessionId, document)
      await client.query('COMMIT')

      return true
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async findById(
    sessionId: SessionId,
    documentId: DocumentId
  ): Promise<DocumentRecord | null> {
    const result = await this.pool.query<DocumentRow>(
      `
        SELECT
          documents.id,
          documents.status,
          documents.storage_path,
          documents.display_name,
          documents.size_bytes,
          documents.page_count,
          documents.created_at,
          documents.updated_at,
          failed_job.error AS failure_code
        FROM documents
        LEFT JOIN LATERAL (
          SELECT jobs.error
          FROM jobs
          WHERE jobs.type = 'ingest_document'
            AND jobs.status = 'failed'
            AND jobs.payload->>'sessionId' = documents.session_id::text
            AND jobs.payload->>'documentId' = documents.id::text
          ORDER BY jobs.completed_at DESC NULLS LAST, jobs.created_at DESC
          LIMIT 1
        ) AS failed_job ON TRUE
        WHERE documents.id = $1 AND documents.session_id = $2
      `,
      [documentId.toString(), sessionId.toString()]
    )
    const row = result.rows[0]

    return row ? toRecord(row) : null
  }

  async listBySession(
    sessionId: SessionId
  ): Promise<readonly DocumentRecord[]> {
    const result = await this.pool.query<DocumentRow>(
      `
        SELECT
          documents.id,
          documents.status,
          documents.storage_path,
          documents.display_name,
          documents.size_bytes,
          documents.page_count,
          documents.created_at,
          documents.updated_at,
          failed_job.error AS failure_code
        FROM documents
        LEFT JOIN LATERAL (
          SELECT jobs.error
          FROM jobs
          WHERE jobs.type = 'ingest_document'
            AND jobs.status = 'failed'
            AND jobs.payload->>'sessionId' = documents.session_id::text
            AND jobs.payload->>'documentId' = documents.id::text
          ORDER BY jobs.completed_at DESC NULLS LAST, jobs.created_at DESC
          LIMIT 1
        ) AS failed_job ON TRUE
        WHERE documents.session_id = $1
        ORDER BY documents.created_at ASC, documents.id ASC
      `,
      [sessionId.toString()]
    )

    return result.rows.map(toRecord)
  }

  async updateStatus(
    sessionId: SessionId,
    documentId: DocumentId,
    status: DocumentStatus,
    updatedAt: Date,
    pageCount?: number
  ): Promise<boolean> {
    const result = await this.pool.query(
      `
        UPDATE documents
        SET status = $1,
            updated_at = $2,
            page_count = COALESCE($5, page_count)
        WHERE id = $3 AND session_id = $4
      `,
      [
        status,
        updatedAt,
        documentId.toString(),
        sessionId.toString(),
        pageCount ?? null,
      ]
    )

    return (result.rowCount ?? 0) > 0
  }

  async countBySession(sessionId: SessionId): Promise<number> {
    const result = await this.pool.query<{ count: number }>(
      `
        SELECT COUNT(*)::int AS count
        FROM documents
        WHERE session_id = $1
      `,
      [sessionId.toString()]
    )

    return result.rows[0]?.count ?? 0
  }

  async delete(sessionId: SessionId, documentId: DocumentId): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM documents WHERE id = $1 AND session_id = $2',
      [documentId.toString(), sessionId.toString()]
    )

    return (result.rowCount ?? 0) > 0
  }
}
