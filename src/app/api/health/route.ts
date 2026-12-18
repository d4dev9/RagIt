import { getPostgresPool } from '../../../infrastructure/database/postgres-pool'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  try {
    await getPostgresPool().query('SELECT 1')

    return Response.json({ status: 'ok' })
  } catch {
    return Response.json({ status: 'error' }, { status: 503 })
  }
}
