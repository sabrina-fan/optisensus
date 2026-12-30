import { imageOrderPlan } from '../../../lib/image-order-plan.ts'
import {
  activeImageProfile,
  fetchImageCreationProfiles,
  type ImageProfile,
} from '../../../lib/image-creation-capabilities.ts'
import { fetchImageAssets, fetchImageProjects } from '../../../lib/image-creation-client.ts'
import type { ImageCreationRequest, ImageCreationTask } from '../../../lib/image-creation-types.ts'
import type { ImageActionStatus } from './image-creation-ui-types.ts'
import { nextLocalId } from './image-creation-ui-helpers.ts'

export function splitProfile(profiles: readonly ImageProfile[], key: string, count: number) {
  const profile = profiles.find((p) => p.profileKey === key)
  return imageOrderPlan(count, profile?.imageLimit)?.split ? profile : undefined
}

export function singleImageRequest(
  profiles: readonly ImageProfile[],
  request: ImageCreationRequest,
): ImageCreationRequest {
  const profile = profiles.find((p) => p.profileKey === request.profileKey)
  if (profile?.imageLimit !== 1 || request.count !== 1) return request
  return { modelId: profile.modelId, configVersion: profile.configVersion, ...request, lookupOnly: true }
}

export async function verifyImageOrder(
  workspaceId: string,
  projectId: string,
  snapshot: ImageCreationRequest,
  recovering = false,
) {
  const projects = await fetchImageProjects(workspaceId)
  if (!projects.ok || !projects.projects.some((p) => p.id === projectId && p.canWrite))
    throw new Error('项目不可写或授权已变化')
  if (!recovering || !snapshot.modelId) await verifyProfile(workspaceId, snapshot)
  await verifyReferences(workspaceId, projectId, snapshot)
}

async function verifyProfile(workspaceId: string, snapshot: ImageCreationRequest) {
  const profiles = await fetchImageCreationProfiles(workspaceId)
  if (!profiles.ok) throw new Error(profiles.error.message)
  const candidates = profiles.value.filter((p) => p.profileKey === snapshot.profileKey)
  const profile = candidates.length === 1 ? candidates[0] : undefined
  if (!activeImageProfile(profile) || profile.purpose !== 'media.generate' || profile.unavailableReason)
    throw new Error('模型版本或授权已变化，请刷新核对')
  if (profile.referenceLimit !== undefined && snapshot.references.length > profile.referenceLimit)
    throw new Error('所选模型不支持当前参考图数量，请核对引用权限与模型上限')
  if (!matchesOrder(profile, snapshot)) throw new Error('模型版本、授权或单笔上限已变化，请刷新核对')
}

function matchesOrder(profile: ImageProfile, snapshot: ImageCreationRequest) {
  if (snapshot.configVersion !== profile.configVersion) return false
  if (snapshot.modelId && snapshot.modelId !== profile.modelId) return false
  if (snapshot.lookupOnly) return profile.imageLimit === 1 && snapshot.count === 1
  return imageOrderPlan(snapshot.split?.total ?? 0, profile.imageLimit)?.split
}

async function verifyReferences(workspaceId: string, projectId: string, snapshot: ImageCreationRequest) {
  if (!snapshot.references.length) return
  const list = await fetchImageAssets(workspaceId, projectId)
  if (!list.ok) throw new Error(list.error.message)
  for (const ref of snapshot.references) {
    if (!list.assets.some((a) => a.id === ref.assetId && a.versionId === ref.versionId))
      throw new Error('参考图版本或项目授权已变化')
  }
}

type SplitRun = {
  workspaceId: string
  projectId: string
  request: ImageCreationRequest
  version: number
  active: () => boolean
  submit: (snapshot: ImageCreationRequest, message: string) => Promise<ImageCreationTask>
}

export async function generateSplit(run: SplitRun): Promise<ImageActionStatus> {
  const total = run.request.count
  const id = nextLocalId('batch')
  let pending = 0
  let sent = 0
  try {
    for (let index = 1; index <= total; index++) {
      const snapshot = { ...run.request, count: 1, configVersion: run.version, split: { id, index, total } }
      await verifyImageOrder(run.workspaceId, run.projectId, snapshot)
      if (!run.active()) throw new Error('已离开当前项目')
      const task = await run.submit(snapshot, `正在分张生成 · 第 ${index}/${total} 张`)
      sent++
      if (task.status === 'pending') pending++
      stopOnFailure(task)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '分张生成中断'
    return {
      state: 'error',
      code: 'IMAGE_SPLIT_STOPPED',
      message: `${message}。已提交 ${sent}/${total} 笔，剩余 ${total - sent} 张未提交。请在历史中逐笔核对，避免整批重发。`,
    }
  }
  return {
    state: pending ? 'pending' : 'success',
    code: '',
    message: `已分 ${total} 笔提交，已归档 ${sent - pending} 张，待查 ${pending} 张。请在生成历史查看每笔用量。`,
  }
}

function stopOnFailure(task: ImageCreationTask) {
  if (task.status === 'failed' || task.status === 'uncertain' || task.invocation?.status === 'unknown')
    throw new Error(task.error?.message ?? '结果未确认')
}
