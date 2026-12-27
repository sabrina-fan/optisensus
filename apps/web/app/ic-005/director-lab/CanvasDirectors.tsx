'use client'

import { useRef, useState } from 'react'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { CaptureNodeCard } from './CanvasPanel.tsx'
import { StageDialog } from './StageDialog.tsx'
import { errorMessage } from './capture.ts'
import { applyDirectorProject, createInitialDocument, isCaptureNode, projectOf } from './document.ts'
import { LEGACY_FIXTURE, PROP_FIXTURE } from './fixtures.ts'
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
  const project = director.metadata.directorProject === undefined ? projectOf(initial) : projectOf(draft)
  for (const asset of project.assets) {
    if (
      asset.source === 'fixture' &&
      ![LEGACY_FIXTURE, PROP_FIXTURE].some((f) => f.path === asset.sourceRef)
    ) {
      throw new Error('该工程引用了非本机合成模型，已阻止加载')
    }
  }
  return applyDirectorProject(draft, project)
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
  const controller = useDirectorLab({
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
    },
  })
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

export function CanvasDirectors(props: Props) {
  const [draft, setDraft] = useState<LabDocument | null>(null)
  // The parent keys this component by workspace, canvas and version.
  const [blocked, setBlocked] = useState<WriteBlock | null>(null)
  const [error, setError] = useState('')
  const { canvas, disabled, onSaved } = props
  const directors = canvas.document.nodes.filter((node) => node.type === 'director')
  const open = (id?: string) => {
    try {
      setError('')
      setDraft(openDirector(canvas, id))
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }
  function close(saved: boolean) {
    setDraft(null)
    if (saved || blocked === 412) void onSaved()
  }
  return (
    <section data-testid="canvas-directors" className={styles.shotGrid}>
      <div className={styles.dialogActions}>
        {directors.length === 0 && (
          <button
            className={styles.secondaryButton}
            type="button"
            data-testid="canvas-director-new"
            disabled={disabled || blocked !== null}
            onClick={() => open()}
          >
            新建三维导演台并取景
          </button>
        )}
        {directors.map((node) => (
          <button
            key={node.id}
            type="button"
            className={styles.secondaryButton}
            data-testid={'canvas-director-' + node.id}
            disabled={disabled || blocked !== null}
            onClick={() => open(node.id)}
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
