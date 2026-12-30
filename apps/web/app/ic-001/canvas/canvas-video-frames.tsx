'use client'
import { useEffect, useRef, useState } from 'react'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import type { CanvasNode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { fetchVideoCreationModels } from '../../../lib/video-generation-client.ts'
import { deriveVideoPolicy } from '../../../lib/video-generation-model.ts'
import { field, nodeDraft, planNode } from './canvas-node-plan.ts'
import { nodeRequest } from './canvas-node-request.ts'
import styles from './CanvasArchive.module.css'

type Frames = { firstFrameNodeId: string; lastFrameNodeId: string }
export type FrameEditor = {
  workspaceId: string
  canvas: CanvasProject
  node: CanvasNode
  disabled: boolean
  onDirty: (editing: boolean) => void
  onSaved: () => void | Promise<void>
}

type Props = FrameEditor & { profile: ModelCapability; promptDirty: boolean }

function savedFrames({ metadata }: CanvasNode): Frames {
  return {
    firstFrameNodeId: field(metadata.firstFrameNodeId),
    lastFrameNodeId: field(metadata.lastFrameNodeId),
  }
}
function withFrames({ document }: CanvasProject, id: string, frames: Frames) {
  const nodes = document.nodes.map((node) => {
    if (node.id !== id) return node
    const metadata = { ...node.metadata }
    for (const [key, value] of Object.entries(frames)) {
      if (value) metadata[key] = value
      else delete metadata[key]
    }
    return { ...node, metadata }
  })
  return { ...document, nodes }
}

const empty = { firstFrameNodeId: '', lastFrameNodeId: '' }

function connectedImages({ canvas, node }: Props) {
  // 通过同一连线计划获取顺序。旧帧断开时仍能选择替代图片。
  const doc = withFrames(canvas, node.id, empty)
  try {
    const { inputs } = planNode(doc, node.id, '选择图片')
    return inputs.filter((item) => {
      const ref = asRecord(item.metadata.assetReference)
      return (
        (item.type === 'image' || item.type === 'panorama') && field(ref?.assetId) && field(ref?.versionId)
      )
    })
  } catch {
    return []
  }
}

export function checkFramePlan(plan: ReturnType<typeof planNode>, profile: ModelCapability) {
  if (!plan.references.some((ref) => ref.role === 'first_frame' || ref.role === 'last_frame')) return
  const policy = deriveVideoPolicy(profile)
  if (!policy || plan.references.some((ref) => !policy.roles.includes(ref.role)))
    throw new Error('当前模型不支持已选参考角色')
  if (plan.references.length > policy.maxReferences) throw new Error('参考输入超过模型上限')
}

function frameError({ canvas, node, profile }: Props, frames: Frames) {
  if (!frames.firstFrameNodeId && !frames.lastFrameNodeId) return ''
  try {
    const doc = withFrames(canvas, node.id, frames)
    const plan = planNode(doc, node.id, nodeDraft(node) || '选择图片')
    checkFramePlan(plan, profile)
    nodeRequest(plan, node.metadata, profile)
    return ''
  } catch (e) {
    return e instanceof Error ? e.message : '请核对首尾帧'
  }
}

async function saveFrames(props: Props, frames: Frames, signal: AbortSignal) {
  const { workspaceId, canvas, node, profile } = props
  const models = await fetchVideoCreationModels(workspaceId)
  signal.throwIfAborted()
  const current = models.find((p) => p.profileKey === profile.profileKey && p.purpose === profile.purpose)
  if (
    !current ||
    current.modelId !== profile.modelId ||
    current.provider !== profile.provider ||
    current.configVersion !== profile.configVersion
  )
    throw new Error('模型授权或版本已变化，请刷新')
  const issue = frameError({ ...props, profile: current }, frames)
  if (issue) throw new Error(issue)
  const result = await saveCanvasDocument(
    workspaceId,
    canvas.id,
    canvas.version,
    withFrames(canvas, node.id, frames),
  )
  if (!result.ok)
    throw new Error(result.error.status === 412 ? '画布已变更，请刷新并核对连线' : result.error.message)
  if (!signal.aborted) await props.onSaved()
}

function useFrames(props: Props) {
  const initial = savedFrames(props.node)
  const [frames, setFrames] = useState(initial)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [props.disabled])

  function changed(next: Frames) {
    return (
      next.firstFrameNodeId !== initial.firstFrameNodeId || next.lastFrameNodeId !== initial.lastFrameNodeId
    )
  }
  function update(next: Frames) {
    setFrames(next)
    setError('')
    props.onDirty(changed(next))
  }
  const dirty = changed(frames)
  const issue = dirty ? frameError(props, frames) : ''
  const locked = props.disabled || props.promptDirty || saving
  async function save() {
    if (active.current || !dirty || locked || issue) return
    const controller = new AbortController()
    active.current = controller
    setSaving(true)
    try {
      await saveFrames(props, frames, controller.signal)
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '首尾帧保存失败')
    } finally {
      active.current = null
      setSaving(false)
    }
  }
  return { frames, update, save, locked, dirty, issue, error, initial }
}

function FrameSelect({
  label,
  value,
  other,
  images,
  disabled,
  select,
}: {
  label: string
  value: string
  other: string
  images: CanvasNode[]
  disabled: boolean
  select: (id: string) => void
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        className={styles.select}
        value={value}
        disabled={disabled}
        onChange={(e) => select(e.target.value)}
      >
        <option value="">不指定</option>
        {value && !images.some((n) => n.id === value) && (
          <option value={value} disabled>
            图片已断开或版本缺失
          </option>
        )}
        {images.map((n) => (
          <option key={n.id} value={n.id} disabled={n.id === other}>
            {n.title} · {n.id}
          </option>
        ))}
      </select>
    </label>
  )
}

type Editor = ReturnType<typeof useFrames>
type Images = ReturnType<typeof connectedImages>
function frameFields(policy: NonNullable<ReturnType<typeof deriveVideoPolicy>>) {
  const choices: { label: string; key: keyof Frames; other: keyof Frames }[] = []
  if (policy.maxReferences < 1) return choices
  if (policy.roles.includes('first_frame'))
    choices.push({ label: '首帧', key: 'firstFrameNodeId', other: 'lastFrameNodeId' })
  if (policy.roles.includes('last_frame'))
    choices.push({ label: '尾帧', key: 'lastFrameNodeId', other: 'firstFrameNodeId' })
  return choices
}

function FrameActions({ editor, hint }: { editor: Editor; hint: string }) {
  const { initial, update, save, dirty, locked, issue, error } = editor
  const message = error || (dirty ? issue : '')
  return (
    <>
      <div className={styles.inlineControls}>
        <button
          type="button"
          className={styles.button}
          disabled={locked || !dirty || !!issue}
          onClick={() => void save()}
        >
          保存首尾帧
        </button>
        {dirty && (
          <button type="button" className={styles.button} disabled={locked} onClick={() => update(initial)}>
            放弃更改
          </button>
        )}
        <span className={styles.hint}>{hint}</span>
      </div>
      {message && <p role="alert">{message}</p>}
    </>
  )
}
function frameHint(promptDirty: boolean, images: Images) {
  if (promptDirty) return '请先保存节点提示词'
  if (!images.length) return '请连接已有素材版本的图片节点。'
  return '仅保存帧设置，不会生成。切换节点前请先保存。'
}
function selected(frames: Frames) {
  return Boolean(frames.firstFrameNodeId || frames.lastFrameNodeId)
}
export function VideoFrames(props: Props) {
  const editor = useFrames(props)
  const { frames, update, locked, initial } = editor
  const policy = deriveVideoPolicy(props.profile)
  if (!policy) return null
  const choices = frameFields(policy)
  if (!choices.length && !selected(initial)) return null
  const images = connectedImages(props)
  return (
    <div className={styles.fieldGroup}>
      <div className={styles.inlineControls}>
        {choices.map(({ label, key, other }) => (
          <FrameSelect
            key={key}
            label={label}
            value={frames[key]}
            other={frames[other]}
            images={images}
            disabled={locked || (!frames[key] && !!frames[other] && policy.maxReferences < 2)}
            select={(id) => update({ ...frames, [key]: id })}
          />
        ))}
        {selected(frames) && (
          <button type="button" className={styles.button} disabled={locked} onClick={() => update(empty)}>
            清除首尾帧
          </button>
        )}
      </div>
      <FrameActions editor={editor} hint={frameHint(props.promptDirty, images)} />
    </div>
  )
}
