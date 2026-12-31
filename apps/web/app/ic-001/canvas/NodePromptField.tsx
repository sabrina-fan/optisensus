'use client'

import { PromptEditor } from './PromptEditor.tsx'
import { useState, useRef, useEffect } from 'react'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { PromptPicker } from '../../workbench/prompts/PromptPicker.tsx'
import { draftFields, nodeDraft } from './node-prompt.ts'
import styles from './CanvasArchive.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  node: CanvasNode
  projectId: string
  draft: string
  locked: boolean
  disableSave?: boolean
  changeDraft: (text: string) => void
  saving: boolean
  setSaving: (saving: boolean) => void
  onSaved: (writtenVersion?: number) => void | Promise<void>
}

function withDraft(canvas: CanvasProject, node: CanvasNode, draft: string) {
  const nodes = canvas.document.nodes.map((item) =>
    item.id === node.id ? { ...item, metadata: { ...item.metadata, ...draftFields(item, draft) } } : item,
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
    if (locked || props.disableSave || !dirty) return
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
      await onSaved(saved.value.id === canvas.id ? saved.value.version : undefined)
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
      <PromptEditor key={node.id} node={node} draft={draft} locked={locked} changeDraft={changeDraft} />
      <PromptPicker key={projectId} workspaceId={workspaceId} disabled={locked} onSelect={changeDraft} />
      <div className={styles.inlineControls}>
        <button
          type="button"
          className={styles.button}
          disabled={locked || props.disableSave || !dirty}
          onClick={() => void save()}
        >
          {saving ? '保存中…' : '保存节点提示词'}
        </button>
        <span className={styles.hint}>
          {props.disableSave
            ? '使用“保存节点设置”一并保存正文。'
            : '仅保存正文，不会生成。切换节点前请先保存。'}
        </span>
      </div>
      {failure && <p role="alert">{failure}</p>}
    </>
  )
}
