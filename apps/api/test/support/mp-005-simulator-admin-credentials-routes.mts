import {
  adminCredentialView,
  createAdminCredential,
  listAdminCredentials,
  revokeAdminCredential,
  rotateAdminCredential,
} from './mp-005-simulator-admin-model.mts'
import {
  adminClaims,
  bodyOf,
  envelope,
  exactKeys,
  hasControlCharacter,
  invalid,
  isRecord,
  KEY,
  patternOf,
  PROVIDER,
  type AdminContext,
} from './mp-005-simulator-admin-common.mts'
import { sendJson } from './mp-005-simulator-http.mts'
import { SimHttpError } from './mp-005-simulator-types.mts'

function parseCredentialMaterial(record: Record<string, unknown>): {
  mode: 'mock' | 'encrypted'
  secret?: string
} {
  const mode = record.mode
  if (mode === 'mock') {
    if (Object.hasOwn(record, 'secret')) invalid()
    return { mode: 'mock' }
  }
  if (mode !== 'encrypted') invalid()
  const secret = record.secret
  if (
    typeof secret !== 'string' ||
    secret.length < 8 ||
    secret.length > 4096 ||
    hasControlCharacter(secret)
  ) {
    invalid()
  }
  return { mode: 'encrypted', secret }
}

async function handleCredentialCollection(ctx: AdminContext, method: string): Promise<void> {
  const claims = adminClaims(ctx)
  if (method === 'GET') {
    sendJson(
      ctx.response,
      200,
      envelope(ctx, { credentials: listAdminCredentials(ctx.state, claims.ownerNamespace) }),
    )
    return
  }
  if (method !== 'POST') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
  const body = await bodyOf(ctx)
  if (!isRecord(body)) invalid()
  exactKeys(body, ['alias', 'provider', 'mode'], ['secret'])
  const alias = patternOf(body.alias, KEY)
  const provider = patternOf(body.provider, PROVIDER)
  const material = parseCredentialMaterial(body)
  const credential = createAdminCredential(ctx.state, claims.ownerNamespace, {
    alias,
    provider,
    ...material,
    actorId: claims.actorId,
    now: new Date().toISOString(),
  })
  sendJson(ctx.response, 201, envelope(ctx, { credential: adminCredentialView(ctx.state, credential) }))
}

async function handleCredentialAction(
  ctx: AdminContext,
  alias: string,
  action: string,
  method: string,
): Promise<void> {
  if (method !== 'POST') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
  const claims = adminClaims(ctx)
  const body = await bodyOf(ctx)
  if (!isRecord(body)) invalid()
  const now = new Date().toISOString()
  if (action === 'rotate') {
    exactKeys(body, ['mode'], ['secret'])
    const material = parseCredentialMaterial(body)
    const credential = rotateAdminCredential(ctx.state, claims.ownerNamespace, alias, {
      ...material,
      actorId: claims.actorId,
      now,
    })
    sendJson(ctx.response, 200, envelope(ctx, { credential: adminCredentialView(ctx.state, credential) }))
    return
  }
  if (action === 'revoke') {
    exactKeys(body, [])
    const credential = revokeAdminCredential(ctx.state, claims.ownerNamespace, alias, {
      actorId: claims.actorId,
      now,
    })
    sendJson(ctx.response, 200, envelope(ctx, { credential: adminCredentialView(ctx.state, credential) }))
    return
  }
  throw new SimHttpError(404, 'NOT_FOUND')
}

export async function handleCredentials(
  ctx: AdminContext,
  parts: readonly string[],
  method: string,
): Promise<void> {
  if (parts.length === 3) {
    await handleCredentialCollection(ctx, method)
    return
  }
  if (parts.length === 5 && parts[3] && KEY.test(parts[3]) && parts[4]) {
    await handleCredentialAction(ctx, parts[3], parts[4], method)
    return
  }
  throw new SimHttpError(404, 'NOT_FOUND')
}
