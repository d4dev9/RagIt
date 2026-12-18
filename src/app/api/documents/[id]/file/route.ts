import { apiError } from '../../../../../lib/api-response'
import { createRequestId } from '../../../../../lib/logger'
import { serveDocumentPdf } from '../../../../../lib/serve-document-pdf'

interface DocumentFileRouteContext {
  readonly params: Promise<{ readonly id: string }>
}

export const runtime = 'nodejs'

export async function GET(
  _request: Request,
  context: DocumentFileRouteContext
): Promise<Response> {
  const requestId = createRequestId()

  try {
    const { id } = await context.params

    return await serveDocumentPdf(id, requestId)
  } catch {
    return apiError('No se pudo abrir el documento', 'INTERNAL_ERROR', requestId, 500)
  }
}
