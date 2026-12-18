CREATE INDEX IF NOT EXISTS jobs_pending_claim_idx
  ON jobs (created_at ASC, id ASC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS jobs_failed_document_lookup_idx
  ON jobs ((payload->>'sessionId'), (payload->>'documentId'), completed_at DESC, created_at DESC)
  WHERE type = 'ingest_document' AND status = 'failed';
