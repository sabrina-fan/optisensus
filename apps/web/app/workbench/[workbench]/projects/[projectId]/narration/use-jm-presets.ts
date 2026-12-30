import { pairOf, type PresetFilters } from './jm-preset-pair.ts'
import { jmPresetClient, type PresetRequests } from '../../../../../../lib/jm-preset-requests.ts'
import { segmentChange } from './jm-preset-segment.ts'
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import { useLatestRequest } from './use-latest-request.ts'
import type { BundleResource, BundleSummary } from '../../../../../../lib/bundles.ts'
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
async function metadata(client: PresetRequests, rows: BundleSummary[], cancelled: () => boolean) {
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
  const client = useMemo(
    () => jmPresetClient(editor.workspaceId, editor.projectId),
    [editor.workspaceId, editor.projectId],
  )
  const [rows, setRows] = useState<BundleSummary[]>([])
  const [details, setDetails] = useState<BundleResource[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [epoch, reload] = useState(0)
  const requests = useLatestRequest()
  useEffect(() => {
    const ticket = requests.begin()
    const current = () => requests.isCurrent(ticket)
    setRows([])
    setDetails([])
    setLoading(true)
    setError('')
    void client
      .run(async (batch) => {
        const result = await batch.directory(async (items) => {
          if (!current()) return
          const type = group === 'jm-camera' ? 'jm-scene' : group
          const data =
            type === 'jm-scene' || type === 'jm-wardrobe'
              ? await metadata(batch, directory(items, type), () => !current())
              : []
          if (!current()) return
          return { items, data }
        })
        if (!current() || !result) return
        setDetails(result.data)
        setRows(result.items)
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
  }, [client, group, epoch, requests])
  return { client, rows, details, loading, error, refresh: () => reload((x) => x + 1) }
}

async function preview(client: PresetRequests, row: BundleSummary) {
  const detail = await client.detail(row.id)
  if (!validPreview(detail)) throw new Error('缺少有效示意图，请联系管理员。')
  const image = new Image()
  image.src = imageURL(client, detail)
  // 图片解码失败不提供 HTTP 状态。核对项目后再决定能否保留编辑器。
  const decoded = await image.decode().then(
    () => true,
    () => false,
  )
  await client.verify()
  if (!decoded) throw new Error('示意图缺失或已下架。')
  return detail
}
type PreviewAction = (batch: PresetRequests, current: () => boolean) => Promise<void>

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
  async function run(keep: boolean, action: PreviewAction) {
    clear(keep)
    const ticket = requests.begin()
    const current = () => requests.isCurrent(ticket)
    setBusy(true)
    try {
      await client.run((batch) => action(batch, current))
    } catch (e) {
      if (current()) setError(reason(e))
    } finally {
      if (current()) setBusy(false)
    }
  }
  function read(row: BundleSummary, apply: boolean | number = false) {
    return run(apply !== false, async (batch, current) => {
      const detail = await preview(batch, row)
      if (!current()) return
      if (apply !== false) {
        requireCurrent(editor, latest.current, detail)
        const change =
          typeof apply === 'number' ? segmentChange(editor, detail, apply) : () => applyPreset(editor, detail)
        await batch.copy(detail.id)
        if (!current()) return
        requireCurrent(editor, latest.current, detail)
        change()
        setMessage(successMessage(editor, apply))
      }
      setSelected(detail)
    })
  }
  function pair(filters: PresetFilters) {
    return run(false, async (batch, current) => {
      const check = (detail: BundleResource) => {
        if (!current()) throw new Error('已离开当前搭配。')
        requireCurrent(editor, latest.current, detail)
      }
      const message = await selectPair(batch, editor, filters, current, check)
      if (current()) setMessage(message)
    })
  }
  return { selected, busy, message, error, read, clear, pair }
}

async function selectPair(
  batch: PresetRequests,
  editor: PresetEditor,
  filters: PresetFilters,
  current: () => boolean,
  check: (row: BundleResource) => void,
) {
  const items = await batch.directory(async (rows) => {
    const choices = directory(rows, 'jm-wardrobe')
    if (editor.form.kind === 'narration') choices.push(...directory(rows, 'jm-scene'))
    return metadata(batch, choices, () => !current())
  })
  const pair = pairOf(editor, items, filters)
  // 全部示意图和授权通过后才留存。异步操作中切换任务或修改草稿时，不覆盖新值。
  const details: BundleResource[] = []
  for (const row of pair.rows) {
    check(row)
    details.push(await preview(batch, row))
  }
  for (const detail of details) {
    check(detail)
    try {
      await batch.copy(detail.id)
    } catch (error) {
      if (detail.kind !== 'jm-scene') throw error
      throw new Error('服装已留存，未应用搭配。' + reason(error), { cause: error })
    }
  }
  for (const detail of details) check(detail)
  for (const detail of details) applyPreset(editor, detail)
  if (pair.style) editor.onTourFieldChange('style', pair.style)
  const note = pair.fallback ? '筛选无匹配，已从全部可用预设中搭配。' : ''
  const save = editor.currentTask ? '保存全部修改' : '保存草稿'
  return (
    note + '已搭配 ' + pair.rows[0].title + ' ＋ ' + pair.scene + '。' + save + '后生效，人物与音色保持不变。'
  )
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
