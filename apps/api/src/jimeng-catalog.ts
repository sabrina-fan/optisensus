import { isRecord } from './mp-005-contract-base.ts'
import type { ModelCapabilityView } from './mp-005-views.ts'

// Administrator's written release, scoped to one published revision. Never infer approval from an account.
function approval() {
  try {
    const raw: unknown = JSON.parse(process.env.OPTISENSUS_JIMENG_APPROVAL ?? 'null')
    if (
      isRecord(raw) &&
      raw.accountTerms === true &&
      raw.watermark === true &&
      raw.portraitRights === true &&
      raw.webConfirmation === true
    )
      return raw
  } catch {
    return undefined
  }
  return undefined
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
  const grant = approval()
  return profiles.filter((p) => {
    if (p.provider !== 'jimeng') return true
    const g = p.generation
    return (
      grant?.environment === environment &&
      grant.tenantId === tenantId &&
      grant.ownerNamespace === ownerNamespace &&
      grant.profileKey === p.profileKey &&
      grant.modelId === p.modelId &&
      grant.configVersion === p.configVersion &&
      verified.has(p.modelId) &&
      p.available &&
      p.authorization.authorized &&
      p.authorization.state === 'active' &&
      (p.authorization.expiresAt === null || Date.parse(p.authorization.expiresAt) > Date.now()) &&
      ['media.generate', 'video.generate'].includes(p.purpose) &&
      g?.kinds.length === 1 &&
      g.kinds[0] === 'video' &&
      g.modes?.length &&
      g.maxCount === 1 &&
      !g.workflows.length &&
      !g.referenceRoles.includes('mask') &&
      g.resolutions.length > 0 &&
      g.resolutions.every((r) => r === '720p' || r === '1080p') &&
      p.parameters.prompt?.type === 'string' &&
      p.parameters.durationSec?.type === 'integer' &&
      Object.keys(p.parameters).every((k) => k === 'prompt' || k === 'durationSec')
    )
  })
}
