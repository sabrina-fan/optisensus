import { generateKeyPairSync } from 'node:crypto'
import { signServiceToken } from '../../../../tools/dev/integration/jwt.mts'
import type { QaLoadEnvironment } from './qa-load-environment-types.mts'

type Context = QaLoadEnvironment['context']

type ReaperIdentity = Pick<
  Context['manifest']['identity'],
  'issuer' | 'audience' | 'environment' | 'tenantId'
>

// 仅本批 IC 队列的合成 worker。私钥留在测试进程，平台只接收公钥。
export function createReaper(identity: ReaperIdentity, ownerNamespace: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const actorId = 'qa-load-reaper'
  const scope = 'media.worker'
  const client = {
    clientId: actorId,
    keyId: 'qa-load-reaper-key',
    environment: identity.environment,
    tenantId: identity.tenantId,
    ownerNamespace,
  }
  const grant = {
    ...client,
    identityType: 'media-worker',
    requiredScopes: [scope],
    allowedScopes: [scope],
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
  }
  function token(): string {
    return signServiceToken({
      ...client,
      actorId,
      scope,
      issuer: identity.issuer,
      audience: identity.audience,
      privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }).token
  }
  return { actorId, grant, token }
}

const reapers = new WeakMap<Context, ReturnType<typeof createReaper>>()

export function reaperFor(context: Context) {
  const existing = reapers.get(context)
  if (existing) return existing
  const ic = context.state.scopes.find((item) => item.identityKey === 'ic' && item.workbench === 'ic')
  if (!ic) throw new Error('缺少 IC 合成工作域')
  const reaper = createReaper(context.manifest.identity, ic.ownerNamespace)
  reapers.set(context, reaper)
  return reaper
}
