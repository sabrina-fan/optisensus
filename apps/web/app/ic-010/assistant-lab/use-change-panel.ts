import { useEffect, useState } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { confirmChange, getChange, listChanges, rejectChange, undoChange } from './assistant-api.ts'
import type { AssistantChange, AssistantChangeDetail } from './assistant-types.ts'

export type ChangeNotice = { state: 'ok' | 'error'; message: string } | null
export type ChangeAction = 'confirm' | 'reject' | 'undo'

type ActionContext = {
  workspaceId: string
  canvasId: string
  detail: AssistantChangeDetail
  setBusy: (value: boolean) => void
  setNotice: (value: ChangeNotice) => void
  onApplied: (canvas: CanvasProject, nodeId?: string) => void
  onMutated: () => void
}

function noticeError(message: string, code: string): ChangeNotice {
  return { state: 'error', message: `${message}（${code}）` }
}

function useChangeList(
  workspaceId: string,
  canvasId: string,
  refreshKey: number,
  reportNotice: (notice: ChangeNotice) => void,
) {
  const [changes, setChanges] = useState<AssistantChange[]>([])
  const [selectedId, setSelectedId] = useState('')

  useEffect(() => {
    let active = true
    if (!canvasId) {
      setChanges([])
      setSelectedId('')
      return
    }
    void listChanges(workspaceId, canvasId).then((result) => {
      if (!active) return
      if (!result.ok) {
        reportNotice(noticeError(result.error.message, result.error.code))
        return
      }
      setChanges(result.value)
      setSelectedId((previous) =>
        result.value.some((item) => item.id === previous) ? previous : (result.value[0]?.id ?? ''),
      )
    })
    return () => {
      active = false
    }
  }, [workspaceId, canvasId, refreshKey, reportNotice])

  return { changes, selectedId, setSelectedId }
}

function useChangeDetail(
  workspaceId: string,
  canvasId: string,
  selectedId: string,
  refreshKey: number,
  reportNotice: (notice: ChangeNotice) => void,
) {
  const [detail, setDetail] = useState<AssistantChangeDetail | null>(null)

  useEffect(() => {
    let active = true
    if (!canvasId || !selectedId) {
      setDetail(null)
      return
    }
    void getChange(workspaceId, canvasId, selectedId).then((result) => {
      if (!active) return
      if (!result.ok) {
        reportNotice(noticeError(result.error.message, result.error.code))
        return
      }
      setDetail(result.value)
    })
    return () => {
      active = false
    }
  }, [workspaceId, canvasId, selectedId, refreshKey, reportNotice])

  return detail
}

async function runChangeAction(ctx: ActionContext, action: ChangeAction, adoptTitle: boolean): Promise<void> {
  ctx.setBusy(true)
  ctx.setNotice(null)
  if (action === 'reject') {
    const result = await rejectChange(ctx.workspaceId, ctx.canvasId, ctx.detail.id)
    ctx.setBusy(false)
    if (!result.ok) {
      ctx.setNotice(noticeError(result.error.message, result.error.code))
      ctx.onMutated()
      return
    }
    ctx.setNotice({ state: 'ok', message: '变更已拒绝，画布保持原版本。' })
    ctx.onMutated()
    return
  }
  const result =
    action === 'confirm'
      ? await confirmChange(ctx.workspaceId, ctx.canvasId, ctx.detail.id, adoptTitle)
      : await undoChange(ctx.workspaceId, ctx.canvasId, ctx.detail.id)
  ctx.setBusy(false)
  if (!result.ok) {
    ctx.setNotice(noticeError(result.error.message, result.error.code))
    ctx.onMutated()
    return
  }
  ctx.setNotice({
    state: 'ok',
    message: action === 'confirm' ? '变更已确认并应用到画布。' : '变更已撤销并恢复到应用前内容。',
  })
  const created = action === 'confirm' ? ctx.detail.preview.addedNodeIds.at(-1) : undefined
  ctx.onApplied(result.value.canvas, created)
  ctx.onMutated()
}

export function useChangePanelState(input: {
  workspaceId: string
  canvasId: string
  refreshKey: number
  onApplied: (canvas: CanvasProject, nodeId?: string) => void
  onMutated: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<ChangeNotice>(null)
  const list = useChangeList(input.workspaceId, input.canvasId, input.refreshKey, setNotice)
  const detail = useChangeDetail(
    input.workspaceId,
    input.canvasId,
    list.selectedId,
    input.refreshKey,
    setNotice,
  )

  async function runAction(action: ChangeAction, adoptTitle = false): Promise<void> {
    if (!detail) return
    await runChangeAction(
      {
        workspaceId: input.workspaceId,
        canvasId: input.canvasId,
        detail,
        setBusy,
        setNotice,
        onApplied: input.onApplied,
        onMutated: input.onMutated,
      },
      action,
      adoptTitle,
    )
  }

  return {
    changes: list.changes,
    selectedId: list.selectedId,
    selectChange: (changeId: string) => {
      list.setSelectedId(changeId)
      setNotice(null)
    },
    detail,
    busy,
    notice,
    runAction: (action: ChangeAction, adoptTitle = false) => void runAction(action, adoptTitle),
  }
}
