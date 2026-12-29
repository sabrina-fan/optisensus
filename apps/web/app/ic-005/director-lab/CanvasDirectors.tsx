'use client'

import { ModelContext } from './ModelLibrary.tsx'
import type { attachModel } from './library-model.ts'
import {
  createContext,
  useContext,
  useImperativeHandle,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { DirectorSave, writeBlocks, type SaveOptions, type WriteBlock } from './director-save.ts'
import { enterDraft, validateFixtures, type DirectorDraft } from './director-draft.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { MovieNode } from './MoviePanel.tsx'
import { CaptureNodeCard } from './CanvasPanel.tsx'
import { StageDialog } from './StageDialog.tsx'
import { errorMessage } from './capture.ts'
import { applyDirectorProject, createInitialDocument, isCaptureNode, projectOf } from './document.ts'
import { migrateActors } from './ue-migration.ts'
import { actorEndpoint } from './ue-loader.ts'
import type { LabDocument } from './model.ts'
import { useDirectorLab } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

export type OpenDirector = (origin: HTMLElement, id: string, report: (text: string) => void) => void
export const DirectorEntry = createContext<RefObject<OpenDirector | null> | null>(null)

type Props = {
  canvas: CanvasProject
  workspaceId: string
  disabled: boolean
  onSaved: () => void | Promise<void>
}

function newDirectorId(nodes: LabDocument['nodes']) {
  let index = 2
  while (nodes.some((n) => n.id === 'director-' + index)) index++
  return 'director-' + index
}

function openDirector(canvas: CanvasProject, selected?: string): LabDocument {
  const { nodes, edges, media } = canvas.document
  const existing = nodes.find((node) => node.id === selected && node.type === 'director')
  if (selected && !existing) throw new Error('画布没有该导演节点')
  const initial = createInitialDocument()
  const template = initial.nodes[0]!
  const director = existing ?? {
    ...template,
    id: nodes.some((node) => node.id === template.id) ? newDirectorId(nodes) : template.id,
    position: { x: nodes.reduce((x, node) => Math.max(x, node.position.x + node.width + 96), 120), y: 96 },
    metadata: { status: 'success' },
  }
  const draft = { directorId: director.id, nodes: existing ? nodes : [...nodes, director], edges, media }
  if (director.metadata.directorProject === undefined) return applyDirectorProject(draft, projectOf(initial))
  const opened = migrateActors(draft, (message) => window.confirm(message))
  validateFixtures(opened)
  return opened
}

type StageProps = SaveOptions & {
  onClose: (saved: boolean) => void
  blocked: WriteBlock | null
}
function coordinatedCapture(writer: DirectorSave, controller: ReturnType<typeof useDirectorLab>) {
  const capture: typeof controller.actions.capture = async (mode) => {
    writer.pause(true)
    try {
      await controller.actions.capture(mode)
    } finally {
      writer.pause(false)
    }
  }
  return capture
}
function useCanvasStage(props: StageProps) {
  const { canvas, workspaceId, blocked, onClose } = props
  const [document, setDocument] = useState(props.draft.document)
  const documentRef = useRef(document)
  const [status, setStatus] = useState({ text: '', retry: false, version: canvas.version, dirty: false })
  const [writer] = useState(() => new DirectorSave(props, setStatus))
  useLayoutEffect(() => writer.start(), [writer])
  const controller = useDirectorLab(
    {
      document,
      documentRef,
      hydrated: true,
      restored: true,
      storageWarning: null,
      commitDocument(next) {
        documentRef.current = next
        setDocument(next)
        writer.edit(next)
      },
      saveCapture: writer.manual,
    },
    actorEndpoint(workspaceId, canvas.id),
    { workspaceId, canvasId: canvas.id, canvasVersion: status.version },
  )
  const capture = coordinatedCapture(writer, controller)
  const [adding, setAdding] = useState(false)
  async function insert(request: ReturnType<typeof attachModel>) {
    if (documentRef.current !== document || controller.loading || controller.capturing)
      throw new Error('工程已修改，请重新添加')
    setAdding(true)
    try {
      const next = await writer.insertModel(request)
      documentRef.current = next
      setDocument(next)
    } finally {
      setAdding(false)
    }
  }
  const library = {
    workspaceId,
    userId: props.userId,
    disabled: !canvas.document || !!blocked || controller.loading || controller.capturing || adding,
    insert,
  }
  const state = controller.captureState
  const stale = state.text.startsWith('已保存') && status.dirty
  const reason = canvas.document ? controller.captureBlockedReason : '请联网返回画布后取景'
  const controls = {
    ...controller,
    capturing: controller.capturing || adding,
    actions: { ...controller.actions, capture },
    captureState: stale ? { state: 'idle' as const, text: '工程有新修改' } : state,
    captureBlockedReason: blocked === null ? reason : writeBlocks[blocked],
    closeStage: () => writer.close(onClose),
  }
  return { controls, writer, status, library }
}
export function CanvasStage(props: StageProps) {
  const { controls, writer, status, library } = useCanvasStage(props)
  const notice = (
    <SaveNotice
      status={status}
      writer={writer}
      blocked={props.blocked}
      onClose={props.onClose}
      busy={controls.capturing}
    />
  )
  return (
    <ModelContext.Provider value={library}>
      <StageDialog controller={controls} saveStatus={notice} />
    </ModelContext.Provider>
  )
}
function SaveNotice({
  status,
  writer,
  blocked,
  onClose,
  busy,
}: Pick<StageProps, 'blocked' | 'onClose'> & {
  status: { text: string; retry: boolean; dirty: boolean }
  writer: DirectorSave
  busy: boolean
}) {
  return (
    <span data-testid="director-save-status" role="status">
      {status.text}
      {blocked === 412 && status.dirty && (
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={busy}
          onClick={() => writer.discard(onClose)}
        >
          放弃本地修改并重载
        </button>
      )}
      {status.retry && (
        <button type="button" disabled={busy} className={styles.secondaryButton} onClick={writer.retry}>
          重试保存
        </button>
      )}
    </span>
  )
}

// Saving changes the canvas version and remounts the controls. Follow the
// same director only if the user hasn't moved focus while the reload ran.
function useDirectorReturn(workspaceId: string, canvasId: string) {
  const entry = (id: string) => JSON.stringify([workspaceId, canvasId, id])
  const panel = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const savedDirector = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const section = panel.current!
    return () => {
      const parent = section.parentElement
      const id = savedDirector.current
      const origin = trigger.current
      if (!id || !parent || !origin || (origin.isConnected && document.activeElement !== origin)) return
      queueMicrotask(() => {
        if (!parent.isConnected || document.activeElement !== document.body) return
        const entry = parent.querySelector<HTMLElement>('[data-director-entry="' + CSS.escape(id) + '"]')
        if (!entry) return
        const node = origin.dataset.node
        if (!node) return entry.focus()
        parent
          .closest('[data-workspace-id]')
          ?.querySelector<HTMLElement>('article[data-node="' + CSS.escape(node) + '"]')
          ?.focus({ preventScroll: true })
      })
    }
  }, [])
  function remember(button: HTMLElement) {
    trigger.current = button
    savedDirector.current = undefined
  }
  function follow(id?: string) {
    savedDirector.current = id ? entry(id) : undefined
  }
  return { panel, entry, remember, follow, trigger }
}

function abandoned(panel: RefObject<HTMLElement | null>, button: HTMLElement) {
  return (
    !panel.current ||
    !button.isConnected ||
    !!panel.current.closest('[inert]') ||
    (!!button.dataset.node && document.activeElement !== button)
  )
}

function useBlockedReturn(
  panel: RefObject<HTMLElement | null>,
  trigger: RefObject<HTMLElement | null>,
  open: boolean,
) {
  const restoreFocus = useRef(false)
  useLayoutEffect(() => {
    if (!restoreFocus.current || open) return
    restoreFocus.current = false
    const origin = trigger.current
    if (origin?.isConnected && origin.dataset.node) origin.focus({ preventScroll: true })
    else panel.current?.querySelector<HTMLElement>('[role="alert"]')?.focus()
  }, [open, panel, trigger])
  return restoreFocus
}

function useStageEntry(props: Props) {
  const { panel, entry, remember, follow, trigger } = useDirectorReturn(props.workspaceId, props.canvas.id)
  const [draft, setDraft] = useState<{ userId: string; draft: DirectorDraft } | null>(null)
  const active = useRef<DirectorDraft | null>(null)
  useLayoutEffect(() => () => active.current?.release(), [])
  const [opening, setOpening] = useState(false)
  // The parent keys this component by workspace, canvas and version.
  const [blocked, setBlocked] = useState<WriteBlock | null>(null)
  const restoreFocus = useBlockedReturn(panel, trigger, !!draft)
  const [error, setError] = useState('')
  const { canvas, onSaved, disabled } = props

  const unavailable = opening || disabled || draft
  const open = async (button: HTMLElement, id?: string, report: (text: string) => void = setError) => {
    if (blocked) return report(writeBlocks[blocked])
    if (unavailable) return
    remember(button)
    try {
      setError('')
      setOpening(true)
      button.setAttribute('aria-busy', 'true')
      const initial = openDirector(canvas, id)
      const next = await enterDraft(initial, props.workspaceId, canvas.id)
      if (abandoned(panel, button)) return next?.draft.release()
      if (!next) {
        report(writeBlocks[403])
        setBlocked(403)
        return
      }
      active.current = next.draft
      setDraft(next)
    } catch (cause) {
      if (abandoned(panel, button)) return
      report(errorMessage(cause))
    } finally {
      button.setAttribute('aria-busy', 'false')
      setOpening(false)
    }
  }
  useImperativeHandle(useContext(DirectorEntry), () => open)
  function close(saved: boolean) {
    if (saved) follow(draft?.draft.document.directorId)
    active.current?.release()
    setDraft(null)
    if (blocked === 412) setBlocked(null)
    if (saved || blocked === 412) void onSaved()
  }
  function onBlock(code: WriteBlock, hide: boolean) {
    setBlocked(code)
    if (hide) {
      restoreFocus.current = true
      active.current?.release()
      setDraft(null)
    }
  }
  return { panel, entry, draft, opening, blocked, error, open, close, onBlock }
}

export function CanvasDirectors(props: Props) {
  const { panel, entry, draft, opening, blocked, error, open, close, onBlock } = useStageEntry(props)
  const { canvas, disabled } = props
  const directors = canvas.document.nodes.filter((n) => n.type === 'director')
  return (
    <section ref={panel} data-testid="canvas-directors" className={styles.shotGrid}>
      <div className={styles.dialogActions}>
        {directors.length === 0 && (
          <button
            className={styles.secondaryButton}
            type="button"
            data-testid="canvas-director-new"
            aria-busy={opening}
            disabled={disabled || blocked !== null}
            onClick={(e) => void open(e.currentTarget)}
          >
            新建三维导演台并取景
          </button>
        )}
        {directors.map((node) => (
          <button
            key={node.id}
            data-director-entry={entry(node.id)}
            type="button"
            className={styles.secondaryButton}
            data-testid={'canvas-director-' + node.id}
            aria-busy={opening}
            disabled={disabled || blocked !== null}
            onClick={(e) => void open(e.currentTarget, node.id)}
          >
            导演台取景 · {node.title}（{node.id}）
          </button>
        ))}
      </div>
      {!draft && blocked !== null && (
        <p role="alert" tabIndex={-1}>
          {writeBlocks[blocked]}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {canvas.document.nodes
        .filter((n) => n.type === 'video' && n.metadata.derivedKind === 'director-movie')
        .map((n) => (
          <MovieNode key={n.id} node={n} />
        ))}
      {canvas.document.nodes.filter(isCaptureNode).map((node) => (
        <CaptureNodeCard key={node.id} node={node} />
      ))}
      {draft && !disabled && (
        <CanvasStage {...props} {...draft} onClose={close} blocked={blocked} onBlock={onBlock} />
      )}
    </section>
  )
}
