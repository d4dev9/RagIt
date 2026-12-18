import type { DocumentId } from '../../domain/documents/document-id'
import type { DocumentStatus } from '../../domain/documents/document-status'
import type { SessionId } from '../../domain/sessions/session-id'
import type { IngestionFailureCode } from '../../domain/documents/ingestion-failure'

export interface DocumentRecord {
  readonly id: DocumentId
  readonly status: DocumentStatus
  readonly storagePath: string | null
  readonly displayName: string
  readonly sizeBytes: number
  readonly pageCount: number
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly failureCode?: IngestionFailureCode
}

export interface DocumentRepository {
  save(sessionId: SessionId, document: DocumentRecord): Promise<void>
  saveIfBelowQuota(
    sessionId: SessionId,
    document: DocumentRecord,
    maxDocuments: number
  ): Promise<boolean>
  findById(
    sessionId: SessionId,
    documentId: DocumentId
  ): Promise<DocumentRecord | null>
  listBySession(sessionId: SessionId): Promise<readonly DocumentRecord[]>
  updateStatus(
    sessionId: SessionId,
    documentId: DocumentId,
    status: DocumentStatus,
    updatedAt: Date,
    pageCount?: number
  ): Promise<boolean>
  countBySession(sessionId: SessionId): Promise<number>
  delete(sessionId: SessionId, documentId: DocumentId): Promise<boolean>
}
