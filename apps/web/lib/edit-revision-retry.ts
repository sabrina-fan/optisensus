import {
  EditRevisionApiError,
  fetchRevisionWorkspace,
  generateRevisionPatch,
  type GeneratePatchRequest,
} from './edit-revision-client.ts'
import { patchStatusLabel } from './edit-revision-model.ts'
import type { RevisionWorkspaceData } from './edit-revision-types.ts'
import { currentCyActor, cyAttempt } from './cy-attempt.ts'

type Draft = Omit<GeneratePatchRequest, 'idempotencyKey'>

export async function submitRevisionDraft(
  actor: string,
  base: string,
  request: Draft,
  workspace: RevisionWorkspaceData,
) {
  if ((await currentCyActor()) !== actor) throw new Error('登录账号已切换，请刷新页面后再生成补丁')
  const versions = request.annotationIds.map(
    (id) => workspace.annotations.find((item) => item.id === id)?.updatedAt,
  )
  const attempt = await cyAttempt('cy007', [actor, base, request, versions])
  const matches = (patch: RevisionWorkspaceData['patches'][number]) =>
    patch.idempotencyKey === attempt.key && patch.createdByUserId === actor
  // 重开后已有记录就刷新状态，当前页尚未拿到记录时由服务端按原单号回放。
  if (attempt.retry && workspace.patches.some(matches)) {
    const current = await fetchRevisionWorkspace(base)
    const saved = current.patches.find(matches)
    if (!saved) throw new Error('无法核对上次提交的补丁，请刷新页面')
    attempt.clear()
    return {
      workspace: current,
      notice: '已找回上次提交的补丁（' + patchStatusLabel(saved.status) + '），未重复生成。',
    }
  }
  try {
    const result = await generateRevisionPatch(base, {
      ...request,
      ...(workspace.patchInputVersion === 2 ? { inputVersion: 2 } : {}),
      idempotencyKey: attempt.key,
    })
    attempt.clear()
    return result
  } catch (error) {
    if (
      error instanceof EditRevisionApiError &&
      ([400, 409, 422].includes(error.status) || error.code === 'EDIT_REVISION_MODEL_FAILED')
    )
      attempt.clear()
    throw error
  }
}
