import { useEffect, useRef, useState } from 'react'
import { bundleClient, type BundleResource, type BundleSummary } from '../../../../../../lib/bundles.ts'
import { asRecord } from '../../../../../../lib/identity-client.ts'
import { defaultDraft, draftOfDetail } from '../../../../../../lib/popost-model.ts'
import type { PopostDraft } from '../../../../../../lib/popost-types.ts'
import { specOf } from '../../../../../ic-001/canvas/bundle-draft.ts'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

function supported(row: BundleSummary) {
  return row.visibility === 'shared' && (row.kind === 'ic-pages' || row.kind === 'ic-popost')
}
function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : '暂时无法读取工程，请重试。'
}
type Selection = { row: BundleResource; draft: PopostDraft }
async function readProject(workspace: string, item: BundleSummary): Promise<Selection> {
  const row = await bundleClient(workspace, 'ic').detail(item.id)
  if (
    !supported(row) ||
    row.kind !== item.kind ||
    row.version !== item.version ||
    row.revision !== item.revision
  )
    throw new Error('工程已更新，请重新打开。')
  const spec = specOf(row)
  if (!spec.scenes.length || spec.scenes.length > 12 || spec.scenes.some((scene) => scene.seconds <= 0))
    throw new Error('分镜数量或时长无效，请选择其他工程。')
  return { row, draft: { name: row.title, spec } }
}
function Original({ workspace, row }: { workspace: string; row: BundleResource }) {
  const labels = asRecord(row.payload.labels)
  const pages = row.kind === 'ic-pages'
  const media = row.media.filter((m) =>
    pages ? m.contentType.startsWith('image/') : m.contentType === 'video/mp4',
  )
  const [failed, setFailed] = useState(false)
  return (
    <div className={styles.original}>
      {media.map((m, i) => {
        const url = bundleClient(workspace, 'ic').mediaURL(row.id, m.key)
        const title = labels?.[m.key]
        const label = typeof title === 'string' ? title : row.title + ' ' + (i + 1)
        if (pages) return <img key={m.key} alt={label} src={url} onError={() => setFailed(true)} />
        const film = (
          <video
            controls
            playsInline
            aria-label={label}
            preload={i ? 'none' : 'metadata'}
            src={url}
            onError={() => setFailed(true)}
          />
        )
        return i ? (
          <details key={m.key}>
            <summary>{label}</summary>
            {film}
          </details>
        ) : (
          <div key={m.key}>{film}</div>
        )
      })}
      {(!media.length || failed) && <p role="status">原件暂时无法预览，仍可查看分镜。</p>}
    </div>
  )
}
function useCatalog(workspace: string) {
  const [items, setItems] = useState<BundleSummary[]>()
  const [selected, setSelected] = useState<Selection>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState('')
  const request = useRef(0)
  const pendingRef = useRef(false)
  useEffect(() => {
    let active = true
    const token = ++request.current
    pendingRef.current = false
    setItems(undefined)
    setSelected(undefined)
    setPending('')
    setError('')
    void bundleClient(workspace, 'ic')
      .list()
      .then(
        (result) => {
          if (!active || request.current !== token) return
          if (!result.canWrite) setError('当前账号没有导入权限。')
          else setItems(result.items.filter(supported))
        },
        (e) => {
          if (active && request.current === token) setError(errorMessage(e))
        },
      )
    return () => {
      active = false
      request.current += 1
      pendingRef.current = false
    }
  }, [workspace])
  async function choose(item: BundleSummary) {
    if (pendingRef.current) return
    pendingRef.current = true
    const token = ++request.current
    setPending(item.id)
    setSelected(undefined)
    setError('')
    try {
      const selection = await readProject(workspace, item)
      if (token === request.current) setSelected(selection)
    } catch (e) {
      if (token === request.current) setError(errorMessage(e))
    } finally {
      if (token === request.current) {
        pendingRef.current = false
        setPending('')
      }
    }
  }
  return { items, selected, error, pending, choose }
}
type Props = { workspace: string; controller: PopostWorkspaceController; onLoad: () => void }
function needsSave({ state }: PopostWorkspaceController) {
  if (state.transfer || state.error) return true
  const saved = state.detail ? draftOfDetail(state.detail) : defaultDraft()
  return JSON.stringify(saved) !== JSON.stringify(state.draft)
}
function ImportPreview({
  selected,
  workspace,
  load,
  dirty,
  busy,
}: {
  selected: Selection
  workspace: string
  load: () => void
  dirty: boolean
  busy: boolean
}) {
  return (
    <div className={styles.importStage}>
      <Original key={selected.row.id} workspace={workspace} row={selected.row} />
      <div>
        <strong>
          {selected.row.kind === 'ic-pages' ? '多页图文' : '视频'} · {selected.draft.spec.width} ×{' '}
          {selected.draft.spec.height}
        </strong>
        <ol>
          {selected.draft.spec.scenes.map((scene, index) => (
            <li key={index}>
              {scene.heading} · {scene.seconds} 秒<p>{scene.body}</p>
            </li>
          ))}
        </ol>
        <p>导入分镜文字、比例和时长，使用叠化。素材和配音保留在原件，不自动渲染。</p>
        {dirty && <p role="status">请先保存当前编排，避免覆盖草稿。</p>}
        <button className={styles.button} type="button" disabled={dirty || busy} onClick={load}>
          导入为新草稿
        </button>
      </div>
    </div>
  )
}
function ImportContent({ workspace, controller, close, onLoad }: Props & { close: () => void }) {
  const { items, selected, error, pending, choose } = useCatalog(workspace)
  const dirty = needsSave(controller)
  function load() {
    if (!selected || dirty || controller.state.busy || !controller.canWrite) return
    controller.actions.importDraft(selected.draft)
    onLoad()
    close()
  }
  return (
    <>
      <div className={styles.importChoices}>
        {items?.map((item) => (
          <button
            className={styles.smallButton}
            key={item.id}
            type="button"
            disabled={!!pending}
            aria-pressed={selected?.row.id === item.id}
            onClick={() => void choose(item)}
          >
            {item.title}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {!items && !error && <p role="status">正在读取随包工程…</p>}
      {items?.length === 0 && <p>暂无已发布的视频或图文工程。</p>}
      {pending && <p role="status">正在加载分镜…</p>}
      {selected && (
        <ImportPreview
          selected={selected}
          workspace={workspace}
          load={load}
          dirty={dirty}
          busy={controller.state.busy}
        />
      )}
    </>
  )
}
export function ImportProject(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  if (!props.controller.canWrite) return null
  return (
    <>
      <button
        type="button"
        className={styles.smallButton}
        disabled={props.controller.state.busy}
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        导入工程
      </button>
      <dialog
        ref={dialog}
        className={styles.importDialog}
        aria-labelledby="popost-import-title"
        onClose={() => setOpen(false)}
      >
        <div className={styles.panelHead}>
          <h2 id="popost-import-title">导入工程</h2>
          <button type="button" className={styles.smallButton} onClick={() => dialog.current?.close()}>
            关闭
          </button>
        </div>
        {open && <ImportContent {...props} close={() => dialog.current?.close()} />}
      </dialog>
    </>
  )
}
