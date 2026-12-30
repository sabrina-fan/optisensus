import { archive, safeTitle } from './board-zip.ts'
import { downloadEntry } from './canvas-media.ts'
import { mediaSource } from './BoardMedia.tsx'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { useArchiveSources } from './BoardArchiveMedia.tsx'
import type { Board } from './use-board.ts'

type Sources = ReturnType<typeof useArchiveSources>
function locationOf(node: CanvasNode, sources: Sources) {
  const inline = mediaSource(node)
  if (inline) return inline
  const entry = sources.get(node.id)
  if (entry && entry.storageKey === node.metadata.storageKey) return entry.url
  return undefined
}
function member(names: Set<string>, title: string, ext: string) {
  const stem = safeTitle(title.replace(/\.[a-z0-9]{1,8}$/iu, '')) || String(names.size + 1)
  const base = Array.from(stem).slice(0, 54).join('').trim()
  let name = base + '.' + ext
  for (let i = 2; names.has(name.toLowerCase()); i++) name = base + ' (' + i + ').' + ext
  names.add(name.toLowerCase())
  return name
}
export async function downloadGroup(
  b: Board,
  node: CanvasNode,
  sources: Sources,
  verify: () => Promise<void>,
) {
  await verify()
  const entries = new Map<string, Uint8Array<ArrayBuffer>>()
  const names = new Set<string>()
  let left = 64 * 1024 * 1024
  for (const child of b.current.nodes) {
    if (child.metadata.groupId !== node.id || !['image', 'panorama', 'audio', 'video'].includes(child.type))
      continue
    const url = locationOf(child, sources)
    if (!url) continue
    const { data, ext } = await downloadEntry(url, left)
    entries.set(member(names, child.title, ext), data)
    left -= data.length
  }
  if (!entries.size) throw Error('分组中没有可下载的图片、音频或视频')
  const file = archive(entries)
  await verify()
  const a = document.createElement('a')
  a.download = (safeTitle(node.title) || '画布分组') + '.zip'
  a.href = URL.createObjectURL(file)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  b.report('已打包 ' + entries.size + ' 个素材')
}
