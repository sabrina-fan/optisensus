import type { BetterAuthContext, BetterAuthInstance } from './auth-better.mts'
import type { ConnectedAuthClient } from './prisma.mts'

export type AuthDeps = {
  client: ConnectedAuthClient
  auth: BetterAuthInstance
  context: BetterAuthContext
  now: () => Date
  resetTtlSeconds: number
  adminSessionTtlSeconds: number
}
