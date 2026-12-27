'use client'

import { useState, useRef, useEffect } from 'react'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { PromptPicker } from '../../workbench/prompts/PromptPicker.tsx'
import { nodeDraft } from './canvas-node-plan.ts'
import styles from './CanvasArchive.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  node: CanvasNode
  projectId: string
  draft: string
  locked: boolean
  changeDraft: (text: string) => void
  saving: boolean
  setSaving: (saving: boolean) => void
  onSaved: () => void | Promise<void>
}

function withDraft(canvas: CanvasProject, node: CanvasNode, draft: string) {
  const field = node.type === 'config' && node.metadata.composerContent != null ? 'composerContent' : 'prompt'
  const nodes = canvas.document.nodes.map((item) =>
    item.id === node.id ? { ...item, metadata: { ...item.metadata, [field]: draft } } : item,
  )
  return { ...canvas.document, nodes }
}

function usePromptSave(props: Props) {
  const { workspaceId, canvas, node, draft, locked, setSaving, onSaved } = props
  const [failure, setFailure] = useState('')
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const dirty = draft !== nodeDraft(node)
  async function save() {
    if (locked || !dirty) return
    setSaving(true)
    setFailure('')
    try {
      const saved = await saveCanvasDocument(
        workspaceId,
        canvas.id,
        canvas.version,
        withDraft(canvas, node, draft),
      )
      if (!active.current) return
      if (!saved.ok) {
        setFailure(
          saved.error.status === 412 ? '画布已更新，请复制当前提示词并重新打开画布。' : saved.error.message,
        )
        return
      }
      await onSaved()
    } finally {
      setSaving(false)
    }
  }
  return { dirty, save, failure }
}

export function NodePromptField(props: Props) {
  const { workspaceId, node, projectId, draft, locked, changeDraft, saving } = props
  const { dirty, save, failure } = usePromptSave(props)
  return (
    <>
      <label htmlFor="node-draft">
        {node.type === 'text' && node.metadata.content ? '修改要求' : '提示词'}
      </label>
      <textarea
        className={styles.select}
        id="node-draft"
        rows={2}
        disabled={locked}
        value={draft}
        onChange={(e) => changeDraft(e.target.value)}
      />
      <PromptPicker key={projectId} workspaceId={workspaceId} disabled={locked} onSelect={changeDraft} />
      <div className={styles.inlineControls}>
        <button
          type="button"
          className={styles.button}
          disabled={locked || !dirty}
          onClick={() => void save()}
        >
          {saving ? '保存中…' : '保存节点提示词'}
        </button>
        <span className={styles.hint}>仅保存正文，不会生成。切换节点前请先保存。</span>
      </div>
      {failure && <p role="alert">{failure}</p>}
    </>
  )
}
