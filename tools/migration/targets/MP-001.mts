import { assertRecord, jsonObject, runAdapter } from '../adapter.mts'
import {
  probeMediaSource,
  type ProbeMediaSourceInput,
  type MediaReadGrantRecord,
} from '../../../apps/api/src/media-primitives.ts'
import { PlatformMediaClient } from '../../../apps/api/src/mp-003-client.ts'

type Input = Pick<ProbeMediaSourceInput, 'caller' | 'context' | 'source'> & { grant: MediaReadGrantRecord }
const response = {
  assetVersionId: 'v7',
  sourceObjectVersion: 'obj7',
  width: 1080,
  height: 1920,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 90,
  firstPts: 0,
  durationPts: 240000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 100000,
  frameRateNumerator: 24,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'mp4',
}
async function probe({ caller, context, source, grant }: Input) {
  const grants: string[][] = [],
    probes: string[][] = [],
    audit: (string | null)[][] = []
  const media = new PlatformMediaClient({
    baseUrl: 'https://media.invalid',
    timeoutMs: 1000,
    authorization: () => 'synthetic',
    fetch: async (_, init) => {
      if (typeof init?.body !== 'string') throw new TypeError('中台请求体必须为 JSON 文本')
      const { context, assetVersionId } = jsonObject(init.body)
      assertRecord(context)
      const { namespace, actorId } = context
      if (typeof namespace !== 'string' || typeof actorId !== 'string' || typeof assetVersionId !== 'string')
        throw new TypeError('探测请求缺少调用身份或素材版本')
      probes.push([namespace, actorId, assetVersionId])
      return Response.json(response)
    },
  })
  const result = await probeMediaSource({
    caller,
    context,
    source,
    media,
    purpose: 'transfer',
    now: () => Date.UTC(2030, 0, 1),
    platform: {
      async issueReadGrant(actor, version, purpose) {
        grants.push([actor.ownerNamespace, actor.actorId, version, purpose])
        return grant
      },
    },
    onAudit: ({ outcome, code }) => audit.push([outcome, code]),
  })
  return {
    kind: result.kind,
    ...(result.kind === 'error' ? { code: result.code } : {}),
    grants,
    probes,
    audit,
  }
}

const { ExtensionOperations } = await import('../../../apps/api/src/extensions/operations.ts')
const { ExtensionOutputLedger } = await import('../../../apps/api/src/extensions/outputs.ts')
const { AccessGuard } = await import('../../../apps/api/src/access-guard.ts')
const { AccessError } = await import('../../../apps/api/src/access-policy.ts')
type Outputs = {
  op: 'outputs'
  workspaceId: string
  workbench: string
  member: boolean
  role: 'member' | 'viewer'
}
async function list({ workspaceId, workbench, member, role }: Outputs) {
  const audit: unknown[] = []
  const guard = new AccessGuard()
  guard.log = (_, fields) => {
    audit.push(fields.outcome)
  }
  const ledger = new ExtensionOutputLedger()
  const ids = new Map([
    [ledger.register('ns_a', {}).outputId, 'own'],
    [ledger.register('ns_b', {}).outputId, 'other'],
  ])
  const workspaces = [
    { id: 'ws1', name: 'test' },
    { id: 'ws2', name: 'other' },
  ]
  const memberships = member ? [{ id: 'm1', workspaceId: 'ws1', userId: 'alice', grants: { e1: role } }] : []
  const entitlements = [
    { id: 'e1', workspaceId: 'ws1', workbench: 'ic' as const, ownerNamespace: 'ns_a' },
    { id: 'e2', workspaceId: 'ws2', workbench: 'ic' as const, ownerNamespace: 'ns_b' },
  ]
  const operations = new ExtensionOperations({
    guard,
    ledger,
    identity: {
      async requireWorkbenchSession() {
        return { user: { id: 'alice' } }
      },
    },
    database: {
      async store() {
        return {
          async membershipFor(ws, user) {
            return memberships.find((m) => m.workspaceId === ws && m.userId === user) ?? null
          },
          async workspaceById(ws) {
            return workspaces.find((w) => w.id === ws) ?? null
          },
          async entitlementFor(ws, bench) {
            return entitlements.find((e) => e.workspaceId === ws && e.workbench === bench) ?? null
          },
        }
      },
    },
  })
  try {
    const { status, body } = await operations.listOutputs(workspaceId, workbench, 'synthetic')
    const { outputs } = body as { outputs: { outputId: string }[] }
    return { status, outputs: outputs.map((o) => ids.get(o.outputId)), audit }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    return { status: error.status, code: error.code, audit }
  }
}
await runAdapter((input: Input | Outputs) => ('op' in input ? list(input) : probe(input)))
