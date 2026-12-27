import { editorBinding, type EditorAccess } from './edit-approval-editor.js'
import { createHash } from 'node:crypto'
import type { AssetStore } from './asset-store.js'
import type { AnimationPlatformService } from './animation-platform.service.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import type { OriginalInput } from './edit-approval/input.js'
import type { CreateFlowInput, OriginalBinding } from './edit-approval/types.js'
import { EditApprovalError } from './edit-approval/errors.js'
import { originalRange, invalidOriginal } from './edit-approval/original-range.js'
import { withOriginal, probeOriginal } from './edit-approval-original-media.js'
import { isRenderError } from './render/errors.js'
import { RENDER_LIMITS } from './render/recipe.js'

export type OriginalAccess = {
  scope: EditApprovalHttpScope
  assets: AssetStore
  platform: AnimationPlatformService
}
function unavailable(): never {
  throw new EditApprovalError('EDIT_ORIGINAL_UNAVAILABLE', '原片版本不存在或项目引用已失效')
}
type Key = Pick<OriginalBinding, 'assetId' | 'versionId'>
function checkFormat(contentType: string, byteSize: number) {
  if (contentType !== 'video/mp4' || byteSize <= 0 || byteSize > RENDER_LIMITS.maxVideoBytes)
    invalidOriginal()
}

async function originalLink({ scope, assets }: OriginalAccess, key: Key) {
  const { projectId, ownerNamespace, workspaceId } = scope
  const asset = await assets.assetById(key.assetId, workspaceId, ownerNamespace)
  if (asset?.status !== 'active') unavailable()
  const ref = await assets.referenceFor(projectId, key.assetId, workspaceId, ownerNamespace)
  if (!ref || ref.state !== 'active' || ref.platformVersionId !== key.versionId) unavailable()
  const link = await assets.versionLinkByPlatformId(key.versionId, workspaceId, ownerNamespace)
  if (!link || link.id !== ref.versionLinkId || link.assetId !== asset.id) unavailable()
  checkFormat(link.contentType, link.byteSize)
  return {
    assetId: asset.id,
    versionId: key.versionId,
    referenceId: ref.id,
    sha256: link.sha256,
    byteSize: link.byteSize,
  }
}

export async function originalBytes(
  access: OriginalAccess,
  key: Omit<OriginalBinding, 'version' | 'timeline' | 'sampleRange'>,
) {
  const { platform, scope } = access
  const bytes = await platform
    .downloadInput(platform.callerOf(scope), key.versionId, key.byteSize)
    .catch(unavailable)
  if (bytes.length !== key.byteSize || createHash('sha256').update(bytes).digest('hex') !== key.sha256)
    unavailable()
  const fresh = await originalLink(access, key)
  if (fresh.referenceId !== key.referenceId || fresh.sha256 !== key.sha256) unavailable()
  return bytes
}
export async function bindOriginal(
  access: OriginalAccess & EditorAccess,
  input: OriginalInput,
  flow: CreateFlowInput,
) {
  const link = await originalLink(access, input)
  const reference = flow.binding.referenceSource
  if (reference && (reference.assetId === link.assetId || reference.sha256 === link.sha256)) invalidOriginal()
  const bytes = await originalBytes(access, link)
  const source = await withOriginal(bytes, probeOriginal).catch((error: unknown) => {
    if (error instanceof EditApprovalError || (isRenderError(error) && error.code === 'RENDER_FAILED'))
      invalidOriginal()
    throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '原片探测服务不可用')
  })
  const selected =
    input.version === 2
      ? await editorBinding(access, link, input.editorRevision, source)
      : { version: 1 as const, timeline: source }
  const sampleRange = originalRange(selected.timeline, input.range, input.version)
  const original = { ...link, ...selected, sampleRange }
  await checkLink(access, original)
  flow.binding.original = original
  flow.timeline = selected.timeline
}

export async function checkLink(access: OriginalAccess, binding: OriginalBinding) {
  const fresh = await originalLink(access, binding)
  const { platform, scope } = access
  const remote = await platform.version(platform.callerOf(scope), binding.versionId).catch(unavailable)
  if (
    remote.status !== 'ready' ||
    remote.versionId !== binding.versionId ||
    remote.sha256 !== binding.sha256 ||
    remote.byteSize !== binding.byteSize ||
    remote.contentType !== 'video/mp4'
  )
    unavailable()
  if (
    fresh.referenceId !== binding.referenceId ||
    fresh.sha256 !== binding.sha256 ||
    fresh.byteSize !== binding.byteSize
  )
    unavailable()
}
