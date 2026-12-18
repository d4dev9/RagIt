import { Pool } from 'pg'

export class MissingDatabaseUrlError extends Error {
  readonly variable = 'DATABASE_URL'

  constructor() {
    super('La variable de entorno DATABASE_URL no está definida')
    this.name = 'MissingDatabaseUrlError'
  }
}

type PoolGlobal = typeof globalThis & {
  ragitPostgresPool?: Pool
}

const DEFAULT_POOL_MAX = 5

function readPoolMax(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.PG_POOL_MAX

  if (!raw) {
    return DEFAULT_POOL_MAX
  }

  const parsed = Number(raw)

  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 50
    ? parsed
    : DEFAULT_POOL_MAX
}

export function getPostgresPool(
  env: Readonly<Record<string, string | undefined>> = process.env
): Pool {
  const connectionString = env.DATABASE_URL

  if (!connectionString) {
    throw new MissingDatabaseUrlError()
  }

  const poolGlobal = globalThis as PoolGlobal
  poolGlobal.ragitPostgresPool ??= new Pool({
    connectionString,
    max: readPoolMax(env),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  })

  return poolGlobal.ragitPostgresPool
}
