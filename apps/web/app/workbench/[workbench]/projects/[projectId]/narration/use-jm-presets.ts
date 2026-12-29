import { narrationPresetAccess } from '../../../../../../lib/narration-access.ts'
import { segmentChange } from './jm-preset-segment.ts'
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import { useLatestRequest } from './use-latest-request.ts'
import { bundleClient, type BundleResource, type BundleSummary } from '../../../../../../lib/bundles.ts'
import {
  applyPreset,
  directory,
  locked,
  validPreview,
  imageURL,
  type PresetEditor,
  type Group,
  type PresetClient,
} from './jm-presets.ts'

function reason(error: unknown) {
  return error instanceof Error ? error.message : '预设读取失败，请重试。'
}
async function metadata(client: PresetClient, rows: BundleSummary[], cancelled: () => boolean) {
  const loaded: BundleResource[] = []
  let next = 0
  async function worker() {
    while (!cancelled()) {
      const index = next++
      const row = rows[index]
      if (!row) return
      const detail = await client.detail(row.id)
      if (validPreview(detail)) loaded[index] = detail
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  return loaded.filter(Boolean)
}
export function useDirectory(editor: PresetEditor, group: Group) {
  const client = useMemo(() => bundleClient(editor.workspaceId, 'jm'), [editor.workspaceId])
  const [rows, setRows] = useState<BundleSummary[]>([])
  const [details, setDetails] = useState<BundleResource[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [epoch, reload] = useState(0)
  const requests = useLatestRequest()
  useEffect(() => {
    const access = narrationPresetAccess(editor.workspaceId)
    const ticket = requests.begin()
    const current = () => requests.isCurrent(ticket)
    setRows([])
    setDetails([])
    setLoading(true)
    setError('')
    void client
      .list()
      .then(async ({ items }) => {
        if (!current()) return
        const type = group === 'jm-camera' ? 'jm-scene' : group
        const data =
          type === 'jm-scene' || type === 'jm-wardrobe'
            ? await metadata(client, directory(items, type), () => !current())
            : []
        if (!current()) return
        await access?.verify()
        if (!current()) return
        setDetails(data)
        setRows(items)
      })
      .catch((e) => {
        if (current()) setError(reason(e))
      })
      .finally(() => {
        if (current()) setLoading(false)
      })
    return () => {
      requests.invalidate()
    }
  }, [client, group, epoch, requests, editor.workspaceId])
  return { client, rows, details, loading, error, refresh: () => reload((x) => x + 1) }
}

async function preview(
  client: PresetClient,
  row: BundleSummary,
  access: ReturnType<typeof narrationPresetAccess>,
) {
  const detail = await client.detail(row.id)
  if (!validPreview(detail)) throw new Error('缺少有效示意图，请联系管理员。')
  const image = new Image()
  image.src = imageURL(client, detail)
  // 图片解码失败不提供 HTTP 状态。核对项目后再决定能否保留编辑器。
  const decoded = await image.decode().then(
    () => true,
    () => false,
  )
  await access?.verify()
  if (!decoded) throw new Error('示意图缺失或已下架。')
  return detail
}
export function usePreview(client: PresetClient, editor: PresetEditor) {
  const [selected, setSelected] = useState<BundleResource>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const requests = useLatestRequest()
  const latest = useRef(editor)
  useLayoutEffect(() => {
    latest.current = editor
  }, [editor])
  function clear(keepSelection = false) {
    requests.invalidate()
    if (!keepSelection) setSelected(undefined)
    setMessage('')
    setError('')
    setBusy(false)
  }
  async function read(row: BundleSummary, apply: boolean | number = false) {
    clear(apply !== false)
    const access = narrationPresetAccess(editor.workspaceId)
    const request = requests.begin()
    setBusy(true)
    try {
      const detail = await preview(client, row, access)
      if (!requests.isCurrent(request)) return
      if (apply !== false) {
        requireCurrent(editor, latest.current, detail)
        const change =
          typeof apply === 'number' ? segmentChange(editor, detail, apply) : () => applyPreset(editor, detail)
        await client.copy(detail.id, 'jm-' + detail.id)
        if (!requests.isCurrent(request)) return
        requireCurrent(editor, latest.current, detail)
        change()
        setMessage(successMessage(editor, apply))
      }
      setSelected(detail)
    } catch (e) {
      if (requests.isCurrent(request)) setError(reason(e))
    } finally {
      if (requests.isCurrent(request)) setBusy(false)
    }
  }
  return { selected, busy, message, error, read, clear }
}

function requireCurrent(editor: PresetEditor, current: PresetEditor, detail: BundleResource) {
  if (detail.visibility !== 'shared') throw new Error('当前任务不可修改。')
  if (
    locked(current) ||
    editor.tour.planRows !== current.tour.planRows ||
    editor.form !== current.form ||
    editor.promptDrafts !== current.promptDrafts ||
    editor.wardrobe !== current.wardrobe ||
    editor.shootingMode !== current.shootingMode ||
    current.currentTask !== editor.currentTask
  )
    throw new Error('任务已变化，请重新选择。')
}

function successMessage(editor: PresetEditor, apply: true | number) {
  if (apply === true) return '已选用并留存此版本，请保存任务。'
  const action = editor.form.kind === 'tour' ? '保存带看路线' : '保存全部修改'
  return '已选用 · 第 ' + (apply + 1) + ' 段，请' + action + '。'
}
