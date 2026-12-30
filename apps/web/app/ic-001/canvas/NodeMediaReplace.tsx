import { useContext, useEffect, useRef, useState } from 'react'
import { replaceNodeMedia } from '../../../lib/ic/canvas/node-media-edit.ts'
import { checkWriter, directorUser } from '../../ic-005/director-lab/director-access.ts'
import { fetchVideoAssets } from '../../../lib/video-generation-client.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { Board } from './use-board.ts'
import { ImageScope } from './BoardPng.tsx'
import styles from './Board.module.css'

type Props = { node: CanvasNode; b: Board }
type Asset = Awaited<ReturnType<typeof fetchVideoAssets>>[number]
const names: Record<string, string> = { image: '图片', audio: '音频', video: '视频' }

export function NodeMediaReplace({ node, b }: Props) {
  const [open, setOpen] = useState(false)
  const ctx = useContext(ImageScope)
  const name = names[node.type]
  if (!name) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={b.locked || ctx?.editing}>
        替换{name}
      </button>
      {open && <Picker key={node.id} node={node} b={b} close={() => setOpen(false)} />}
    </>
  )
}

type PickerProps = Props & { close: () => void }
function usePicker({ node, b, close }: PickerProps) {
  const ctx = useContext(ImageScope)
  const workspace = ctx?.state.activeWorkspace
  const projects = workspace?.projects?.filter((p) => p.canWrite) ?? []
  const [project, setProject] = useState(projects[0]?.id ?? '')
  const [assets, setAssets] = useState<Asset[]>([])
  const [source, choose] = useState<Asset | File>()
  const file = useRef<HTMLInputElement>(null)
  const form = useReplacement({ node, b, close }, project, source)
  const { warn } = form
  useEffect(() => {
    if (!workspace || !project) return
    let current = true
    void fetchVideoAssets(workspace.id, project).then(
      (list) => {
        if (current)
          setAssets(list.filter((a) => a.status === 'active' && a.contentType.startsWith(node.type + '/')))
      },
      () => {
        if (current) warn('项目素材加载失败，请重新选择项目')
      },
    )
    return () => {
      current = false
    }
  }, [workspace, project, node.type, warn])
  return { ...form, file, source, assets, projects, project, choose, setProject, setAssets }
}
function useReplacement({ node, b, close }: PickerProps, project: string, source: Asset | File | undefined) {
  const ctx = useContext(ImageScope)
  const workspace = ctx?.state.activeWorkspace
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const active = useRef(false)
  const running = useRef(false)
  const owner = useRef<ReturnType<typeof directorUser> | null>(null)
  useEffect(() => {
    active.current = true
    owner.current = directorUser().catch(() => null)
    dialog.current?.showModal()
    return () => {
      active.current = false
    }
  }, [])
  async function submit() {
    if (!workspace || !ctx || !source || !ready(b, running.current)) return
    running.current = true
    setBusy(true)
    warn('')
    const authorize = async () => {
      const user = await owner.current
      if (!user || (await checkWriter(workspace.id)) !== user) throw Error('操作权限已变化')
    }
    try {
      await authorize()
      if (!active.current) return
      const next = await replaceNodeMedia({
        workspaceId: workspace.id,
        projectId: project,
        canvas: ctx.canvas,
        nodeId: node.id,
        source: source instanceof File ? source : { assetId: source.id, versionId: source.versionId },
      })
      await authorize()
      if (!active.current) return
      b.inherit(next.document, [node.id], authorize)
      ctx.state.collection.applyCanvas(next)
      ctx.state.collection.mergeSummary(next)
      ctx.state.collection.setActionState({
        state: 'success',
        message: '已替换' + names[node.type] + '，可撤销',
      })
      close()
    } catch (e) {
      warn(e instanceof Error ? e.message : '替换未完成，请重新打开核对')
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { dialog, busy, error, submit, warn }
}
function ready(b: Board, running: boolean) {
  return !running && !b.locked && !b.dirty
}
function Picker(props: PickerProps) {
  const { b, node, close } = props
  const fields = usePicker(props)
  const { dialog, busy, source, error, project, submit } = fields
  return (
    <dialog
      ref={dialog}
      data-panel
      className={styles.dialog}
      aria-label="替换节点素材"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => (busy ? e.preventDefault() : close())}
    >
      <header>
        <strong>替换{names[node.type]}</strong>
        <button disabled={busy} onClick={close}>
          取消
        </button>
      </header>
      <fieldset disabled={busy}>
        <MediaFields node={node} fields={fields} />
        {b.dirty ? (
          <p>请先保存画布，再替换素材。</p>
        ) : !project ? (
          <p>没有可写项目</p>
        ) : (
          <p>保留原有连线，历史任务继续使用原版本。</p>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className={styles.primary}
          disabled={b.dirty || !source || !project || b.locked}
          onClick={() => void submit()}
        >
          {busy ? '正在替换…' : '确认替换'}
        </button>
      </fieldset>
    </dialog>
  )
}

function MediaFields({ node, fields }: { node: CanvasNode; fields: ReturnType<typeof usePicker> }) {
  const { file, source, assets, projects, project, choose, setProject, setAssets, warn } = fields
  return (
    <>
      <label>
        素材项目
        <select
          value={project}
          onChange={(e) => {
            choose(undefined)
            setAssets([])
            warn('')
            setProject(e.target.value)
            if (file.current) file.current.value = ''
          }}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        选择已有素材
        <select
          value={source && 'id' in source ? source.id : ''}
          onChange={(e) => {
            choose(assets.find((a) => a.id === e.target.value))
            if (file.current) file.current.value = ''
          }}
        >
          <option value="">选择同类型素材</option>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · v{a.versionNumber}
            </option>
          ))}
        </select>
      </label>
      <label>
        或上传文件
        <input
          type="file"
          ref={file}
          accept={node.type + '/*'}
          onChange={(e) => choose(e.target.files?.[0])}
        />
      </label>
    </>
  )
}
