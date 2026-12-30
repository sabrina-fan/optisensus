import { accessFail } from '../access-policy.js'
import { authorizedModelOf } from '../model-gateway-budget.js'
import type { ModelCapabilityView } from '../mp-005-views.js'
import type { VideoPurpose } from './types.ts'
import { unresolved, workflowOnly } from './workflow.ts'

type VideoProfile = ModelCapabilityView & { purpose: VideoPurpose }

function videoProfile(profile: ModelCapabilityView): profile is VideoProfile {
  if (profile.purpose !== 'media.generate' && profile.purpose !== 'video.generate') return false
  // 发布的 kinds 优先。旧目录可能省略 generation，不能仅凭用途推断视频能力。
  return profile.generation
    ? profile.generation.kinds.includes('video')
    : profile.capabilities.includes('generation.video')
}

export function scriptProfile(profile: ModelCapabilityView, purpose: string) {
  if (profile.purpose !== purpose) return false
  return (
    profile.purpose === 'script.storyboard' ||
    videoProfile(profile) ||
    (profile.purpose === 'media.generate' && workflowOnly(profile))
  )
}

export async function ordinaryProfile(
  list: (purpose: VideoPurpose) => Promise<ModelCapabilityView[]>,
  key: string,
  pinned?: VideoPurpose,
) {
  // 初选只有档案键，跨用途同名不能猜选。已有任务只验证冻结用途。
  const profiles = pinned
    ? await list(pinned)
    : [...(await list('media.generate')), ...(await list('video.generate'))]
  const matches = profiles.filter((profile) => profile.profileKey === key)
  const profile = matches[0]
  if (workflowOnly(profile)) unresolved()
  if (matches.length !== 1 || !profile || !videoProfile(profile))
    accessFail('MODEL_PROFILE_NOT_FOUND', '视频档案不存在或不唯一', 404, 'profile_missing')
  authorizedModelOf(profile)
  return profile
}
