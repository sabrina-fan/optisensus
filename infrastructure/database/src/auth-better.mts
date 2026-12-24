import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { admin } from 'better-auth/plugins/admin'
import type { ConnectedAuthClient } from './prisma.mts'

export type BetterAuthRuntimeConfig = {
  baseURL: string
  trustedOrigins?: readonly string[]
  sessionSecret: string
  cookieSecure: boolean
  sessionTtlSeconds: number
}

type PrismaAdapterClient = Parameters<typeof prismaAdapter>[0]

function trustedOrigins(config: BetterAuthRuntimeConfig): string[] {
  return [...new Set([config.baseURL, ...(config.trustedOrigins ?? [])])]
}

export function buildBetterAuth(client: ConnectedAuthClient, config: BetterAuthRuntimeConfig) {
  return betterAuth({
    database: prismaAdapter(client as unknown as PrismaAdapterClient, { provider: 'postgresql' }),
    secret: config.sessionSecret,
    baseURL: config.baseURL,
    trustedOrigins: trustedOrigins(config),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        mustChangePassword: {
          type: 'boolean',
          required: false,
          defaultValue: true,
          input: false,
          returned: true,
        },
      },
    },
    plugins: [admin()],
    telemetry: { enabled: false },
    session: { expiresIn: config.sessionTtlSeconds },
    advanced: {
      useSecureCookies: config.cookieSecure,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
    },
  })
}

export type BetterAuthInstance = ReturnType<typeof buildBetterAuth>
export type BetterAuthContext = Awaited<BetterAuthInstance['$context']>
