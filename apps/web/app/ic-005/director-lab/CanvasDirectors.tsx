'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { CaptureNodeCard } from './CanvasPanel.tsx'
import { StageDialog } from './StageDialog.tsx'
import { errorMessage } from './capture.ts'
import { applyDirectorProject, createInitialDocument, isCaptureNode, projectOf } from './document.ts'
import { migrateActors } from './ue-migration.ts'
import { actorEndpoint } from './ue-loader.ts'
import { PROP_FIXTURE } from './fixtures.ts'
import type { LabDocument } from './model.ts'
import { useDirectorLab } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

type Props = {
  canvas: CanvasProject
  workspaceId: string
  disabled: boolean
  onSaved: () => void | Promise<void>
}

function openDirector(canvas: CanvasProject, selected?: string): LabDocument {
  const { nodes, edges, media } = canvas.document
  const existing = nodes.find((node) => node.id === selected && node.type === 'director')
  if (selected && !existing) throw new Error('画布没有该导演节点')
  const initial = createInitialDocument()
  const template = initial.nodes[0]!
  const director = existing ?? {
    ...template,
    id: nodes.some((node) => node.id === template.id) ? 'director-' + crypto.randomUUID() : template.id,
    position: { x: nodes.reduce((x, node) => Math.max(x, node.position.x + node.width + 96), 120), y: 96 },
    metadata: { status: 'success' },
  }
  const draft = { directorId: director.id, nodes: existing ? nodes : [...nodes, director], edges, media }
  if (director.metadata.directorProject === undefined) return applyDirectorProject(draft, projectOf(initial))
  const opened = migrateActors(draft, (message) => window.confirm(message))
  const project = projectOf(opened)
  for (const asset of project.assets) {
    if (asset.source === 'fixture' && ![PROP_FIXTURE].some((f) => f.path === asset.sourceRef)) {
      throw new Error('该工程引用了非本机合成模型，已阻止加载')
    }
  }
  return opened
}

const writeBlocks = {
  412: '画布版本已变化，请返回画布后重新打开导演台',
  403: '无权写入当前画布，请刷新页面核对权限',
}
type WriteBlock = keyof typeof writeBlocks
type StageProps = Props & {
  initial: LabDocument
  onClose: (saved: boolean) => void
  blocked: WriteBlock | null
  onBlock: (status: WriteBlock) => void
}
function useCanvasStage({ canvas, workspaceId, initial, onClose, blocked, onBlock }: StageProps) {
  const [document, setDocument] = useState(initial)
  const documentRef = useRef(document)
  const version = useRef(canvas.version)
  const [savedVersion, setSavedVersion] = useState(canvas.version)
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
      },
      async saveCapture({ nodes, edges, media }) {
        const saved = await saveCanvasDocument(workspaceId, canvas.id, version.current, {
          ...canvas.document,
          nodes,
          edges,
          media,
        })
        if (!saved.ok) {
          if (saved.error.status === 413) throw new Error('画布文档超过大小限制，无法继续追加截图')
          const { status } = saved.error
          if (status === 412 || status === 403) {
            onBlock(status)
            throw new Error(writeBlocks[status])
          }
          throw new Error(saved.error.message)
        }
        if (saved.value.id !== canvas.id || saved.value.version !== version.current + 1)
          throw new Error('画布版本不匹配')
        version.current = saved.value.version
        setSavedVersion(saved.value.version)
      },
    },
    actorEndpoint(workspaceId, canvas.id),
    { workspaceId, canvasId: canvas.id, canvasVersion: savedVersion },
  )
  return {
    ...controller,
    captureBlockedReason: blocked === null ? controller.captureBlockedReason : writeBlocks[blocked],
    closeStage: () => onClose(version.current !== canvas.version),
  }
}

function CanvasStage(props: StageProps) {
  const controller = useCanvasStage(props)
  return <StageDialog controller={controller} />
}

// Saving changes the canvas version and remounts the controls. Follow the
// same director only if the user hasn't moved focus while the reload ran.
function useDirectorReturn(workspaceId: string, canvasId: string) {
  const entry = (id: string) => JSON.stringify([workspaceId, canvasId, id])
  const panel = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const savedDirector = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const section = panel.current!
    return () => {
      const parent = section.parentElement
      const id = savedDirector.current
      if (!id || !parent || document.activeElement !== trigger.current) return
      queueMicrotask(() => {
        if (!parent.isConnected || document.activeElement !== document.body) return
        parent.querySelector<HTMLElement>('[data-director-entry="' + CSS.escape(id) + '"]')?.focus()
      })
    }
  }, [])
  function remember(button: HTMLButtonElement) {
    trigger.current = button
    savedDirector.current = undefined
  }
  function follow(id?: string) {
    savedDirector.current = id ? entry(id) : undefined
  }
  return { panel, entry, remember, follow }
}

export function CanvasDirectors(props: Props) {
  const { panel, entry, remember, follow } = useDirectorReturn(props.workspaceId, props.canvas.id)
  const [draft, setDraft] = useState<LabDocument | null>(null)
  // The parent keys this component by workspace, canvas and version.
  const [blocked, setBlocked] = useState<WriteBlock | null>(null)
  const [error, setError] = useState('')
  const { canvas, disabled, onSaved } = props
  const directors = canvas.document.nodes.filter((node) => node.type === 'director')
  const open = (button: HTMLButtonElement, id?: string) => {
    remember(button)
    try {
      setError('')
      setDraft(openDirector(canvas, id))
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }
  function close(saved: boolean) {
    if (saved) follow(draft?.directorId)
    setDraft(null)
    if (saved || blocked === 412) void onSaved()
  }
  return (
    <section ref={panel} data-testid="canvas-directors" className={styles.shotGrid}>
      <div className={styles.dialogActions}>
        {directors.length === 0 && (
          <button
            className={styles.secondaryButton}
            type="button"
            data-testid="canvas-director-new"
            disabled={disabled || blocked !== null}
            onClick={(e) => open(e.currentTarget)}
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
            disabled={disabled || blocked !== null}
            onClick={(e) => open(e.currentTarget, node.id)}
          >
            导演台取景 · {node.title}（{node.id}）
          </button>
        ))}
      </div>
      {!draft && blocked !== null && <p role="alert">{writeBlocks[blocked]}</p>}
      {error && <p role="alert">{error}</p>}
      {canvas.document.nodes.filter(isCaptureNode).map((node) => (
        <CaptureNodeCard key={node.id} node={node} />
      ))}
      {draft && !disabled && (
        <CanvasStage {...props} initial={draft} onClose={close} blocked={blocked} onBlock={setBlocked} />
      )}
    </section>
  )
}
