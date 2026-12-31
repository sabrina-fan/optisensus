import { validPackage } from './canvas-package-format.ts'
import { asRecord } from '../../canvas-archive-wire.ts'
import { listCanvases, type CanvasExportPackage } from '../../canvas-archive-client.ts'
import { sha256HexOf } from '../../upload-stream.ts'
import type { importCanvasPackage } from './canvas-package-client.ts'

type Entry = CanvasExportPackage['projects'][number]
export function manifestIssues({ project, files }: Entry) {
  const keys = new Set(files.map((f) => f.storageKey))
  const errors = files.filter((file) => !file.sha256).map((file) => file.path + ' 缺少媒体摘要')
  for (const node of project.nodes) {
    const metadata = asRecord(asRecord(node)?.metadata)
    if (!metadata) {
      errors.push('节点格式无效')
      continue
    }
    for (const key of [metadata.storageKey, metadata.sourceStorageKey, metadata.originalStorageKey]) {
      if (typeof key === 'string' && !keys.has(key)) errors.push(node.title + ' 缺少媒体 ' + key)
    }
  }
  return errors
}

export async function readManifest(file: File) {
  const value: unknown = JSON.parse(await file.text())
  if (asRecord(value)?.version !== 3) throw Error('仅支持 v3 JSON 清单')
  if (!validPackage(value) || !value.projects.length) throw Error('清单格式、日期或媒体摘要无效')
  const ids = value.projects.map((item) => item.project.id)
  if (new Set(ids).size !== ids.length) throw Error('清单包含重复画布编号')
  return value
}

export function manifestLabel(entry: Entry) {
  const { project, files } = entry
  return (
    project.title +
    ' · ' +
    project.nodes.length +
    ' 节点 · ' +
    project.connections.length +
    ' 连线 · ' +
    files.length +
    ' 媒体'
  )
}

export async function submitManifest(
  ws: string,
  manifest: CanvasExportPackage,
  index: number,
  write: typeof importCanvasPackage,
) {
  const entry = manifest.projects[index]
  if (!entry) throw Error('请选择一张画布')
  const selected = { ...manifest, projects: [entry] }
  const slot = 'ic:manifest:' + sha256HexOf(new TextEncoder().encode(JSON.stringify([ws, selected])))
  const previous = sessionStorage.getItem(slot)
  if (previous) {
    const list = await listCanvases(ws)
    if (!list.ok) throw Error('暂时无法核对画布列表，请稍后再试')
  }
  const requestId = previous ?? crypto.randomUUID()
  sessionStorage.setItem(slot, requestId)
  const result = await write(ws, { package: selected, requestId })
  if (!result.ok) {
    const { status, message } = result.error
    if (status >= 500 || status < 400) throw Error('未收到有效回执。再次确认时会先核对列表，再用原单重试。')
    if (!previous) sessionStorage.removeItem(slot)
    throw Error(message)
  }
  sessionStorage.removeItem(slot)
  const copy = result.value[0]!
  return {
    copy,
    href: '/ic-001/canvas?' + new URLSearchParams({ workspaceId: ws, canvasId: copy.id }).toString(),
  }
}
