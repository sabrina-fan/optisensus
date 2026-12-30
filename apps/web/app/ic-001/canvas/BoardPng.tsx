import { createContext, useContext, useRef, useEffect, useState } from 'react'
import type { CanvasProject, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { Board } from './use-board.ts'
import { appendPng, grant, verifyOriginal } from './board-png.ts'
import { copyImage, type Piece } from './board-image.ts'
import styles from './Board.module.css'

type Scope = { canvas: CanvasProject; state: CanvasWorkspaceController; editing: boolean }
export const ImageScope = createContext<Scope | null>(null)
export type Intent = { node: CanvasNode; src: string; tool?: string; pieces?: Piece[]; project?: boolean }
type Props = {
  b: Board
  intent: Intent
  close: () => void
  verify: (node: CanvasNode, signal: AbortSignal) => Promise<void>
  authorize: () => Promise<void>
}
async function share(
  { b, intent, close }: Props,
  { state, canvas }: Scope,
  project: string,
  signal: AbortSignal,
  check: () => Promise<void>,
) {
  const target = state.activeWorkspace
  if (!target?.projects?.some((p) => p.id === project && p.canWrite)) throw Error('目标项目不可写')
  await verifyOriginal(canvas, intent.node, intent.src, signal, target.id)
  await check()
  await grant(target.id, canvas, intent.node, project, signal)
  await check()
  close()
  b.report('已授权所选项目使用此版本，可手动选择看图档案')
}
function useSubmit(props: Props, scope: Scope) {
  const { b, intent, verify, authorize } = props
  const { canvas, state } = scope
  const workspace = state.activeWorkspace!.id
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])
  const [busy, set] = useState(false)
  const [error, warn] = useState('')
  async function recover(saved: CanvasProject, check: () => Promise<void>, message: string) {
    try {
      await check()
    } catch {
      return
    }
    b.inherit(saved.document, [], authorize)
    accept(state, saved, message)
  }
  async function submit(project: string) {
    if (running.current || b.locked) return
    if (scope.editing) {
      warn('请先完成节点属性编辑')
      return
    }
    const controller = new AbortController()
    running.current = controller
    const { signal } = controller
    warn('')
    set(true)
    const { node } = intent
    const check = () => verify(node, signal)
    let saved: CanvasProject | undefined
    try {
      await check()
      if (intent.project) return await share(props, scope, project, signal, check)
      const pieces = intent.pieces ?? (await copyImage(b, node, intent.src))
      const next = await appendPng(
        { workspace, canvas, board: b, source: node, verify: check, signal },
        pieces,
        (base) => {
          saved = base
        },
      )
      b.inherit(
        next.document,
        pieces.map((p) => p.node.id),
        authorize,
      )
      accept(state, next)
    } catch (e) {
      const message = e instanceof Error ? e.message : '未能保存图片'
      warn(message)
      if (saved && !signal.aborted) await recover(saved, check, message)
    } finally {
      running.current = null
      set(false)
    }
  }
  return { busy, error, submit }
}
function accept(state: CanvasWorkspaceController, canvas: CanvasProject, error?: string) {
  state.collection.applyCanvas(canvas)
  state.collection.mergeSummary(canvas)
  state.collection.setActionState(
    error ? { state: 'error', message: error } : { state: 'success', message: '已保存图片' },
  )
}
function Details({
  scope,
  intent,
  project,
  select,
}: {
  scope: Scope
  intent: Intent
  project: string
  select: (value: string) => void
}) {
  return intent.project ? (
    <>
      <p>允许所选项目使用这张图片的当前版本。不会调用模型。</p>
      <label>
        目标项目
        <select value={project} onChange={(e) => select(e.target.value)}>
          <option value="">请选择可写项目</option>
          {scope.state.activeWorkspace?.projects
            ?.filter((p) => p.canWrite)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
    </>
  ) : (
    <>
      {intent.pieces && <p role="alert">超过画布内嵌无损保存上限，原图已保留。</p>}
      <p>
        先保存当前画布，再上传 {intent.pieces?.length ?? 1} 张
        PNG，创建相连的授权副本。其他项目需单独授权，不会调用模型。
      </p>
    </>
  )
}
export function PngDialog(props: Props) {
  const scope = useContext(ImageScope)!
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const { intent, close } = props
  const { busy, error, submit } = useSubmit(props, scope)
  const [project, select] = useState('')
  const title = intent.project ? '授权给项目' : intent.pieces ? '保存大图' : '新建授权副本'
  return (
    <dialog
      data-panel
      className={styles.dialog}
      aria-label={intent.tool ?? title}
      ref={ref}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.ctrlKey || e.metaKey) && e.key === 's') e.preventDefault()
      }}
      onCancel={(e) => {
        if (busy) e.preventDefault()
        else close()
      }}
    >
      <header>
        <strong>{title}</strong>
        <button disabled={busy} onClick={close}>
          取消
        </button>
      </header>
      <fieldset disabled={busy}>
        <Details scope={scope} intent={intent} project={project} select={select} />
        {error && <p role="alert">{error}</p>}
        <button
          className={styles.primary}
          disabled={!!intent.project && !project}
          onClick={() => void submit(project)}
        >
          {busy ? '保存中…' : intent.project ? '确认授权' : '保存画布并追加原件'}
        </button>
      </fieldset>
    </dialog>
  )
}
