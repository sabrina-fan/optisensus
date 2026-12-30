import { useEffect, useRef, useState } from 'react'
import { checkWriter, directorUser } from '../../ic-005/director-lab/director-access.ts'
import { useArchiveSource } from './BoardArchiveMedia.tsx'
import { mediaSource } from './BoardMedia.tsx'
import { frame } from './board-model.ts'
import type { Board } from './use-board.ts'
import { imageLabels, processImage, reversePrompt, type Process, type ImageTool } from './board-image.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { ImageDialog } from './BoardImageDialog.tsx'
import { downloadGroup } from './board-download.ts'
import { useArchiveSources } from './BoardArchiveMedia.tsx'

type Selection = { node: CanvasNode; tool: ImageTool; src: string }
export type Choose = (selection: Selection) => void

export function ImageCommands({ b, node, choose }: { b: Board; node: CanvasNode; choose: Choose }) {
  const archive = useArchiveSource(node)
  const src = mediaSource(node) ?? archive
  if (!['image', 'panorama'].includes(node.type) || !src) return null
  return (
    <>
      {imageLabels.map((tool) => (
        <button key={tool} aria-label={tool} disabled={b.locked} onClick={() => choose({ node, tool, src })}>
          {tool}
        </button>
      ))}
    </>
  )
}

type Job = { selection: Selection; controller: AbortController }
function useOperation(b: Board, workspace: string) {
  const owner = useRef<Promise<string | null> | null>(null)
  const [active, set] = useState<Selection>()
  const current = useRef(b)
  current.current = b
  const job = useRef<Job | null>(null)
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  useEffect(() => {
    owner.current = directorUser().catch(() => null)
    return () => {
      job.current?.controller.abort()
      job.current = null
    }
  }, [workspace])
  function close() {
    job.current?.controller.abort()
    job.current = null
    working(false)
    set(undefined)
    warn('')
    b.surface.current?.focus({ preventScroll: true })
  }
  async function verify(node: CanvasNode, signal: AbortSignal) {
    const actor = await owner.current
    if (!actor || actor !== (await checkWriter(workspace)))
      throw Error('账号或写入权限已变化，请重新打开画布')
    signal.throwIfAborted()
    const latest = current.current
    if (
      latest.locked ||
      !latest.surface.current ||
      !b.current.nodes.includes(node) ||
      latest.current.nodes !== b.current.nodes ||
      latest.current.edges !== b.current.edges
    )
      throw Error('画布已变化，请重新选择原图')
  }
  return { job, working, warn, close, verify, busy, error, active, set }
}
export function useImageTools(b: Board, workspace: string) {
  const state = useOperation(b, workspace)
  const sources = useArchiveSources()
  const { active, busy, error } = state
  async function run(selection: Selection, edit?: { img: HTMLImageElement; op: Process }) {
    if (state.job.current || b.locked) return
    const { node } = selection
    const controller = new AbortController()
    state.job.current = { controller, selection }
    state.working(true)
    state.warn('')
    const verify = () => state.verify(node, controller.signal)
    try {
      await verify()
      const graph = edit
        ? await processImage(b, node, edit.img, edit.op, controller.signal)
        : reversePrompt(b, node)
      if (edit) await verify()
      state.close()
      b.commit(graph)
      b.setView(frame(graph.nodes, b.size()))
      b.report(outcome(node, edit ? graph.selection.length : 0))
    } catch (reason) {
      if (controller.signal.aborted) return
      const message = errorOf(reason)
      if (edit) state.warn(message)
      else b.report(message)
    } finally {
      if (!controller.signal.aborted) {
        state.job.current = null
        state.working(false)
      }
    }
  }
  function choose(selection: Selection) {
    if (state.job.current || b.locked) return
    if (selection.tool === '反推提示词') void run(selection)
    else state.set(selection)
  }
  return {
    choose,
    download: (node: CanvasNode) => {
      const controller = new AbortController()
      void downloadGroup(b, node, sources, () => state.verify(node, controller.signal)).catch((e: unknown) =>
        b.report(errorOf(e)),
      )
    },
    dialog: active && (
      <ImageDialog
        selection={active}
        busy={busy || b.locked}
        error={error}
        close={state.close}
        apply={(img, op) => void run(active, { img, op })}
      />
    ),
  }
}
function outcome(node: CanvasNode, count: number) {
  if (count) return '已生成 ' + count + ' 张图片，原图已保留'
  return (
    '已建立反推配置。保存后在节点工具中使用已授权的看图档案。' +
    (node.metadata.assetReference ? '' : '原图缺少授权素材版本，暂不能提交。')
  )
}
function errorOf(reason: unknown) {
  return reason instanceof Error ? reason.message : '图片处理失败'
}
