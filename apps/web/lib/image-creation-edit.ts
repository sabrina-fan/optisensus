import { prefixedPrompt } from './ic-generation-prompt.ts'
import { asRecord } from './identity-client.ts'
import { fetchImageAssets, fetchImageProjects } from './image-creation-client.ts'
import { fetchImageCapabilities } from './image-creation-capabilities.ts'
import { imageCreationProjectBase, requestImageJson } from './image-creation-http.ts'
import { validateImageCreation } from './image-creation-model.ts'
import { uploadImageReference } from './image-creation-upload.ts'
import type { ImageCreationRequest } from './image-creation-types.ts'

export type EditSource = { workspaceId: string; projectId: string; assetId: string; versionId: string }
export type EditTarget = EditSource & {
  profileKey: string
  modelId: string
  configVersion: number
  aspectRatio: string
  quality?: string
  resolution?: string
}
export type ImageEdit = { prompt: string; marked?: File }

const blueInstruction =
  '参考图中蓝色高亮覆盖区域是需要修改的位置，蓝色只是编辑标记，不要保留在最终图像中。只修改蓝色高亮区域，其他区域的构图、人物、文字、光影和风格保持不变。修改要求：'

async function currentImage(source: EditSource) {
  const { workspaceId, projectId, assetId, versionId } = source
  const projects = await fetchImageProjects(workspaceId)
  if (!projects.ok || !projects.projects.some((p) => p.id === projectId && p.canWrite))
    throw new Error('当前项目不可写')
  const list = await fetchImageAssets(workspaceId, projectId)
  if (!list.ok) throw new Error(list.error.message)
  const asset = list.assets.find((item) => item.id === assetId && item.versionId === versionId)
  if (!asset) throw new Error('图片不属于当前项目或版本已变更')
  return asset
}

export async function readEditImage(source: EditSource) {
  await currentImage(source)
  const { workspaceId, projectId, assetId, versionId } = source
  const base = imageCreationProjectBase(workspaceId, projectId)
  const response = await requestImageJson(
    `${base}/assets/${encodeURIComponent(assetId)}/versions/${encodeURIComponent(versionId)}/read-grants`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose: 'transfer' }),
    },
  )
  if (!response.ok) throw new Error(response.error.message)
  const grant = asRecord(response.payload.grant)
  if (
    response.payload.status !== 'ok' ||
    grant?.versionId !== versionId ||
    grant.method !== 'GET' ||
    grant.purpose !== 'transfer' ||
    typeof grant.url !== 'string'
  )
    throw new Error('原图读取授权无效')
  const result = await fetch(grant.url, {
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  })
  if (!result.ok) throw new Error('原图读取失败，请重新打开')
  return createImageBitmap(await result.blob())
}

export function markedPrompt(prompt: string, system = '') {
  return prefixedPrompt(blueInstruction + prompt.trim(), system)
}

export function editPrompt(edit: ImageEdit) {
  return edit.marked ? markedPrompt(edit.prompt) : edit.prompt
}

export async function prepareImageEdit(
  target: EditTarget,
  edit: ImageEdit,
  system = '',
): Promise<ImageCreationRequest> {
  const { workspaceId, projectId, profileKey, configVersion, aspectRatio, assetId, versionId } = target
  const asset = await currentImage(target)
  const profiles = await fetchImageCapabilities(workspaceId)
  if (!profiles.ok) throw new Error(profiles.error.message)
  const prompt = editPrompt(edit)
  const check = validateImageCreation(
    {
      prompt,
      profileKey,
      aspectRatio,
      countInput: '1',
      references: [{ assetId, versionId, name: asset.name, contentType: asset.contentType }],
    },
    profiles.value,
    [asset],
    system,
  )
  if (!check.ok) throw new Error(check.error.message)
  if (check.profile.modelId !== target.modelId || check.profile.configVersion !== configVersion)
    throw new Error('模型版本已变更，请重新选择')
  const snapshot = {
    ...check.request,
    modelId: target.modelId,
    configVersion,
    ...(target.quality ? { quality: target.quality } : {}),
    ...(target.resolution ? { resolution: target.resolution } : {}),
  }
  if (!edit.marked) return snapshot
  const uploaded = await uploadImageReference(workspaceId, projectId, edit.marked)
  if (!uploaded.ok) throw new Error(uploaded.error.message)
  await currentImage(target)
  return { ...snapshot, references: [uploaded.value.reference] }
}

export function editTarget(target: EditTarget) {
  const { quality, resolution, ...source } = target
  return {
    ...source,
    ...(quality && quality !== 'auto' ? { quality } : {}),
    ...(resolution && resolution !== 'auto' ? { resolution } : {}),
  }
}

export async function verifyEditRetry(
  workspaceId: string,
  projectId: string,
  snapshot: ImageCreationRequest,
  recovering = false,
) {
  const reference = snapshot.references[0]
  if (!snapshot.configVersion || !reference || snapshot.references.length !== 1 || snapshot.count !== 1)
    throw new Error('图片编辑快照不完整')
  await currentImage({ workspaceId, projectId, ...reference })
  // 原键恢复按已受理的快照核对，不能以当前发布版本否决旧单。
  if (recovering && snapshot.modelId) return
  await verifyEditProfile(workspaceId, snapshot)
}

async function verifyEditProfile(workspaceId: string, snapshot: ImageCreationRequest) {
  const profiles = await fetchImageCapabilities(workspaceId)
  if (!profiles.ok) throw new Error(profiles.error.message)
  const profile = profiles.value.find(
    (p) => p.profileKey === snapshot.profileKey && p.configVersion === snapshot.configVersion,
  )
  if (!profile?.available || (snapshot.modelId && profile.modelId !== snapshot.modelId))
    throw new Error('模型版本已变更或授权失效，请重新选择')
}
