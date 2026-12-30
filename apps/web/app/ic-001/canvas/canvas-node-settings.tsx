import { useState } from 'react'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import type { CanvasNode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { audioFields } from './canvas-node-request.ts'
import { field, nodeKind } from './canvas-node-plan.ts'
import { draftFields, nodeDraft } from './node-prompt.ts'
import styles from './CanvasArchive.module.css'

type Edit = { draft?: string; patch?: Record<string, string>; models?: Record<string, string> }
export function useNodeEdits(canvas: CanvasProject) {
  const [edits, set] = useState(new Map<string, Edit>())
  return (node: CanvasNode) => {
    const edit = edits.get(node.id) ?? {}
    const metadata = { ...node.metadata, ...edit.patch }
    const current = { ...node, metadata }
    const mode = nodeKind(current)
    function update(change: Edit) {
      set((prev) => new Map(prev).set(node.id, { ...prev.get(node.id), ...change }))
    }
    function patch(key: string, value: string) {
      update({ patch: { ...edit.patch, [key]: value } })
    }
    const dirty = Object.keys(edit.patch ?? {}).some((key) => metadata[key] !== node.metadata[key])
    const document = canvas.document
    return {
      canvas: dirty
        ? {
            ...canvas,
            document: { ...document, nodes: document.nodes.map((n) => (n.id === node.id ? current : n)) },
          }
        : canvas,
      node: current,
      mode,
      patch,
      dirty,
      draft: edit.draft ?? nodeDraft(node),
      changeDraft: (draft: string) => update({ draft }),
      selection: edit.models?.[mode] ?? '',
      select: (key: string) => update({ models: { ...edit.models, [mode]: key } }),
      reset: () => update({ patch: {} }),
    }
  }
}
export type NodeEdit = ReturnType<ReturnType<typeof useNodeEdits>>

type Props = {
  edit: NodeEdit
  profile: ModelCapability | undefined
  locked: boolean
  workspaceId: string
  canvas: CanvasProject
  setSaving: (saving: boolean) => void
  onSaved: () => void | Promise<void>
}

function audioDefault(name: string, voice: string) {
  return name === 'voice' ? voice : '档案默认'
}
function AudioControls({ edit, profile }: { edit: NodeEdit; profile: ModelCapability }) {
  const { prefix, voice, options } = audioFields(profile)
  const meta = edit.node.metadata
  const fields = profile.parameters
  const choices = [{ key: prefix + 'Voice', name: 'voice', label: '音色' }, ...options]
  const speed = prefix + 'Speed'
  const rate = meta[speed] ?? 1
  return (
    <>
      {choices.map(({ key, name, label }) => {
        const schema = fields[name]
        const value = field(meta[key])
        if (!value && name !== 'voice' && !schema) return null
        const fallback = field(schema?.default) || audioDefault(name, voice)
        const props = {
          className: styles.select,
          value,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
            edit.patch(key, e.target.value),
        }
        return (
          <label key={key}>
            {label}
            {schema?.enum ? (
              <select {...props}>
                <option value="">默认（{fallback}）</option>
                {value && !schema.enum.includes(value) && <option value={value}>{value}（未授权）</option>}
                {schema.enum.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            ) : (
              <input {...props} placeholder={fallback} />
            )}
          </label>
        )
      })}
      <label>
        语速
        <input
          className={styles.select}
          type="number"
          step="0.01"
          min={0.5}
          max={2}
          value={typeof rate === 'number' ? rate : field(rate)}
          onChange={(e) => edit.patch(speed, e.target.value)}
        />
      </label>
      {['referenceAudioNodeId', 'mimoVoiceCloneAudioNodeId'].map((key) =>
        meta[key] ? (
          <button type="button" className={styles.button} key={key} onClick={() => edit.patch(key, '')}>
            移除参考音频 {field(meta[key])}
          </button>
        ) : null,
      )}
    </>
  )
}

async function saveSettings({ edit, canvas, workspaceId, onSaved }: Props) {
  const { node, draft } = edit
  const nodes = canvas.document.nodes.map((n) =>
    n.id === node.id ? { ...node, metadata: { ...node.metadata, ...draftFields(node, draft) } } : n,
  )
  const result = await saveCanvasDocument(workspaceId, canvas.id, canvas.version, {
    ...canvas.document,
    nodes,
  })
  if (!result.ok)
    throw new Error(result.error.status === 412 ? '画布版本已变化，请核对后重开' : result.error.message)
  await onSaved()
}

const fieldLayout = { border: 0, padding: 0, margin: 0, minWidth: 0 }
export function NodeSettings(props: Props) {
  const { edit, profile, locked, setSaving } = props
  const [error, fail] = useState('')
  async function save() {
    setSaving(true)
    fail('')
    try {
      await saveSettings(props)
    } catch (e) {
      fail(e instanceof Error ? e.message : '设置保存失败')
    } finally {
      setSaving(false)
    }
  }
  if (edit.node.type !== 'config' && edit.mode !== 'audio') return null
  return (
    <>
      <fieldset disabled={locked} className={styles.inlineControls} style={fieldLayout}>
        {edit.node.type === 'config' && (
          <label>
            生成模式
            <select
              className={styles.select}
              value={edit.mode}
              onChange={(e) => edit.patch('generationMode', e.target.value)}
            >
              <option value="text">文本</option>
              <option value="image">图片</option>
              <option value="video">视频</option>
              <option value="audio">音频</option>
            </select>
          </label>
        )}
        {edit.mode === 'audio' && profile && <AudioControls edit={edit} profile={profile} />}
        <button type="button" className={styles.button} disabled={!edit.dirty} onClick={() => void save()}>
          保存节点设置
        </button>
        {edit.dirty && (
          <>
            <button type="button" className={styles.button} onClick={edit.reset}>
              放弃设置
            </button>
            <span className={styles.hint}>请先保存设置和提示词，再生成。</span>
          </>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
