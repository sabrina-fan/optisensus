import { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import { bundleClient, type BundleResource, type BundleSummary } from '../../../../../../lib/bundles.ts'
import {
  applyPreset,
  applyArea,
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
  useEffect(() => {
    let cancelled = false
    setRows([])
    setDetails([])
    setLoading(true)
    setError('')
    void client
      .list()
      .then(async ({ items }) => {
        if (cancelled) return
        const type = group === 'jm-camera' ? 'jm-scene' : group
        if (type === 'jm-scene' || type === 'jm-wardrobe') {
          const data = await metadata(client, directory(items, type), () => cancelled)
          if (!cancelled) setDetails(data)
        }
        if (!cancelled) setRows(items)
      })
      .catch((e) => {
        if (!cancelled) setError(reason(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [client, group, epoch])
  return { client, rows, details, loading, error, refresh: () => reload((x) => x + 1) }
}

async function preview(client: PresetClient, row: BundleSummary) {
  const detail = await client.detail(row.id)
  if (!validPreview(detail)) throw new Error('缺少有效示意图，请联系管理员。')
  const image = new Image()
  image.src = imageURL(client, detail)
  await image.decode().catch(() => {
    throw new Error('示意图缺失或已下架。')
  })
  return detail
}
export function usePreview(client: PresetClient, editor: PresetEditor) {
  const [selected, setSelected] = useState<BundleResource>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const ticket = useRef(0)
  const latest = useRef(editor)
  useLayoutEffect(() => {
    latest.current = editor
  }, [editor])
  useEffect(
    () => () => {
      ticket.current++
    },
    [],
  )
  function clear() {
    ticket.current++
    setSelected(undefined)
    setMessage('')
    setError('')
    setBusy(false)
  }
  async function read(row: BundleSummary, apply: boolean | number = false) {
    clear()
    const request = ticket.current
    setBusy(true)
    try {
      const detail = await preview(client, row)
      if (ticket.current !== request) return
      if (apply !== false) {
        requireCurrent(editor, latest.current, detail)
        await client.copy(detail.id, 'jm-' + detail.id)
        if (ticket.current !== request) return
        requireCurrent(editor, latest.current, detail)
        if (typeof apply === 'number') applyArea(latest.current, detail, apply)
        else applyPreset(latest.current, detail)
        setMessage(
          typeof apply === 'number' ? '已选用该区域，请保存带看路线。' : '已选用，原版已留存。请保存草稿。',
        )
      }
      setSelected(detail)
    } catch (e) {
      if (ticket.current === request) setError(reason(e))
    } finally {
      if (ticket.current === request) setBusy(false)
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
    editor.wardrobe !== current.wardrobe ||
    editor.shootingMode !== current.shootingMode ||
    current.currentTask?.version !== editor.currentTask?.version
  )
    throw new Error('任务已变化，请重新选择。')
}
