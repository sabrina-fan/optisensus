'use client'

import {
  createDraft,
  publishDraft,
  reauthorizeDraft,
  readDraft,
  reconcileDraft,
  requestDraftGrant,
  requestDraftRender,
  saveDraftVersion,
} from './draft-client.ts'
import { draftGrantExpiry, type DraftGrantKind, type DraftSaveInput } from './draft-model.ts'
import { applyDraftDetail, refreshDraftWorkspace, type DraftStore } from './draft-store.ts'

type DraftActionContext = {
  store: DraftStore
  base: string
  assetsPath: string
}

export type DraftActions = {
  create(input: DraftSaveInput): Promise<boolean>
  saveVersion(draftId: string, input: DraftSaveInput): Promise<boolean>
  refresh(): Promise<void>
  open(draftId: string): Promise<void>
  reconcile(draftId: string): Promise<void>
  reauthorize(draftId: string): Promise<void>
  publish(draftId: string): Promise<void>
  render(draftId: string): Promise<void>
  grant(draftId: string, referenceId: string, kind: DraftGrantKind): Promise<void>
}

function beginAction(store: DraftStore, key: string): boolean {
  if (store.busyKey !== undefined) return false
  store.setBusyKey(key)
  store.setNotice(undefined)
  return true
}

function endAction(store: DraftStore): void {
  store.setBusyKey(undefined)
}

async function reloadSelected(context: DraftActionContext, draftId: string): Promise<void> {
  const result = await readDraft(context.base, draftId)
  if (result.ok) applyDraftDetail(context.store, result.data)
}

async function reloadAfterFailure(context: DraftActionContext, draftId: string): Promise<void> {
  await reloadSelected(context, draftId)
}

async function createAction(context: DraftActionContext, input: DraftSaveInput): Promise<boolean> {
  if (!beginAction(context.store, 'create')) return false
  const result = await createDraft(context.base, input)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    return false
  }
  applyDraftDetail(context.store, result.data)
  context.store.setGrant(undefined)
  context.store.setNotice({
    tone: 'success',
    text: `草稿「${result.data.title}」已保存，可离线继续编辑。`,
  })
  return true
}

async function saveVersionAction(
  context: DraftActionContext,
  draftId: string,
  input: DraftSaveInput,
): Promise<boolean> {
  if (!beginAction(context.store, `version:${draftId}`)) return false
  const result = await saveDraftVersion(context.base, draftId, input)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    if (result.code === 'DRAFT_VERSION_CONFLICT') await reloadAfterFailure(context, draftId)
    return false
  }
  applyDraftDetail(context.store, result.data)
  context.store.setNotice({
    tone: 'success',
    text: `已保存版本 ${result.data.currentVersion}，历史版本可在下方查看。`,
  })
  return true
}

async function refreshAction(context: DraftActionContext): Promise<void> {
  context.store.setBusyKey('refresh')
  await refreshDraftWorkspace(
    context.store,
    context.base,
    context.assetsPath,
    context.store.selected?.draftId ?? null,
  )
  endAction(context.store)
}

async function openAction(context: DraftActionContext, draftId: string): Promise<void> {
  if (!beginAction(context.store, `open:${draftId}`)) return
  const result = await readDraft(context.base, draftId)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    return
  }
  applyDraftDetail(context.store, result.data)
  context.store.setGrant(undefined)
}

async function reconcileAction(context: DraftActionContext, draftId: string): Promise<void> {
  if (!beginAction(context.store, `reconcile:${draftId}`)) return
  const result = await reconcileDraft(context.base, draftId)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    await reloadAfterFailure(context, draftId)
    return
  }
  applyDraftDetail(context.store, result.data.draft)
  const { drained, pending } = result.data.outbox
  context.store.setNotice({
    tone: 'success',
    text: drained > 0 ? `已补登 ${drained} 条引用，待处理 ${pending} 条。` : '没有待补登引用，未重复登记。',
  })
}

async function reauthorizeAction(context: DraftActionContext, draftId: string): Promise<void> {
  if (!beginAction(context.store, `authorize:${draftId}`)) return
  const result = await reauthorizeDraft(context.base, draftId)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    await reloadAfterFailure(context, draftId)
    return
  }
  applyDraftDetail(context.store, result.data)
  context.store.setNotice({ tone: 'success', text: '已重新授权，播放与下载已恢复。' })
}

async function publishAction(context: DraftActionContext, draftId: string): Promise<void> {
  if (!beginAction(context.store, `publish:${draftId}`)) return
  const result = await publishDraft(context.base, draftId)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    await reloadAfterFailure(context, draftId)
    return
  }
  applyDraftDetail(context.store, result.data)
  context.store.setNotice({
    tone: 'success',
    text: `草稿已发布为版本 ${result.data.currentVersion}。`,
  })
}

async function renderAction(context: DraftActionContext, draftId: string): Promise<void> {
  if (!beginAction(context.store, `render:${draftId}`)) return
  const result = await requestDraftRender(context.base, draftId)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    await reloadAfterFailure(context, draftId)
    return
  }
  await reloadSelected(context, draftId)
  context.store.setNotice({
    tone: 'success',
    text: `渲染请求 ${result.data.requestId} 已排队（版本 ${result.data.version}）。`,
  })
}

async function grantAction(
  context: DraftActionContext,
  draftId: string,
  referenceId: string,
  kind: DraftGrantKind,
): Promise<void> {
  if (!beginAction(context.store, `grant:${kind}:${referenceId}`)) return
  const result = await requestDraftGrant(context.base, draftId, kind, referenceId)
  endAction(context.store)
  if (!result.ok) {
    context.store.setNotice({ tone: 'error', text: result.message })
    await reloadAfterFailure(context, draftId)
    return
  }
  context.store.setGrant(result.data)
  context.store.setNotice({
    tone: 'success',
    text: `已申请短时${kind === 'playback' ? '预览' : '下载'}授权，有效期至 ${draftGrantExpiry(result.data.expiresAt)}。`,
  })
}

export function createDraftActions(store: DraftStore, base: string, assetsPath: string): DraftActions {
  const context: DraftActionContext = { store, base, assetsPath }
  return {
    create: (input) => createAction(context, input),
    saveVersion: (draftId, input) => saveVersionAction(context, draftId, input),
    refresh: () => refreshAction(context),
    open: (draftId) => openAction(context, draftId),
    reconcile: (draftId) => reconcileAction(context, draftId),
    reauthorize: (draftId) => reauthorizeAction(context, draftId),
    publish: (draftId) => publishAction(context, draftId),
    render: (draftId) => renderAction(context, draftId),
    grant: (draftId, referenceId, kind) => grantAction(context, draftId, referenceId, kind),
  }
}
