import { isRecord } from './mp-005-contract-base.ts'
import type { ModelCapabilityView } from './mp-005-views.ts'

// Administrator's written release, scoped to one published revision. Never infer approval from an account.
function approvals() {
  try {
    const raw: unknown = JSON.parse(process.env.OPTISENSUS_JIMENG_APPROVAL ?? '[]')
    const grants: unknown[] = Array.isArray(raw) ? raw : [raw]
    return grants
      .filter(isRecord)
      .filter(
        (grant) =>
          grant.accountTerms === true &&
          grant.watermark === true &&
          grant.portraitRights === true &&
          grant.webConfirmation === true,
      )
  } catch {
    return []
  }
}
const verified = new Set([
  'seedance2.0',
  'seedance2.0mini',
  'seedance2.0fast',
  'seedance2.0fast_vip',
  'seedance2.0_vip',
  'seedance1.0fast',
  'seedance1.5pro',
])

export function scopedVideoCatalog(
  profiles: ModelCapabilityView[],
  environment: string,
  tenantId: string,
  ownerNamespace: string,
) {
  const grants = approvals().filter(
    (grant) =>
      grant.environment === environment &&
      grant.tenantId === tenantId &&
      grant.ownerNamespace === ownerNamespace,
  )
  return profiles.filter((p) => p.provider !== 'jimeng' || grants.some((grant) => approved(grant, p)))
}

function approved(grant: Record<string, unknown>, p: ModelCapabilityView) {
  return (
    grant.purpose === p.purpose &&
    grant.profileKey === p.profileKey &&
    grant.modelId === p.modelId &&
    grant.configVersion === p.configVersion &&
    isJimengModel(p.modelId) &&
    authorized(p) &&
    supported(p)
  )
}

function authorized(p: ModelCapabilityView) {
  const auth = p.authorization
  return (
    p.available &&
    auth.authorized &&
    auth.state === 'active' &&
    (auth.expiresAt === null || Date.parse(auth.expiresAt) > Date.now()) &&
    ['media.generate', 'video.generate'].includes(p.purpose)
  )
}
function supported(p: ModelCapabilityView) {
  const g = p.generation
  return (
    g &&
    g.kinds.length === 1 &&
    g.kinds[0] === 'video' &&
    g.modes?.length &&
    g.maxCount === 1 &&
    !g.workflows.length &&
    !g.referenceRoles.includes('mask') &&
    validOptions(p.parameters, g.resolutions)
  )
}
function validOptions(fields: ModelCapabilityView['parameters'], resolutions: readonly string[]) {
  return (
    resolutions.length > 0 &&
    resolutions.every((r) => r === '720p' || r === '1080p') &&
    fields.prompt?.type === 'string' &&
    fields.durationSec?.type === 'integer' &&
    Object.keys(fields).every((k) => k === 'prompt' || k === 'durationSec')
  )
}

export function isJimengModel(modelId: string) {
  return verified.has(modelId)
}
