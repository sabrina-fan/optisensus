'use client'
import { useEffect, useState } from 'react'
import type { CanvasProject, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import { appendTextResult } from './canvas-node-plan.ts'
import { nodeRequest } from './canvas-node-request.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { field, nodeDraft, nodeKind, planNode } from './canvas-node-plan.ts'
import { nodeProfiles, runNode } from './canvas-node-client.ts'
import styles from './CanvasArchive.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  projects: readonly CanvasProjectOption[]
  disabled: boolean
  onSaved: () => void | Promise<void>
}

function message(error: unknown) {
  if (!(error instanceof Error)) return '节点生成失败'
  const code = field(asRecord(error)?.code)
  return code ? code + ' · ' + error.message : error.message
}

function preview(
  canvas: CanvasProject,
  node: CanvasNode,
  draft: string,
  profile: ModelCapability | undefined,
) {
  try {
    const plan = planNode(canvas.document, node.id, draft)
    const body = profile ? nodeRequest(plan, node.metadata, profile) : {}
    return { ...plan, body }
  } catch (error) {
    return message(error)
  }
}

type FormProps = Props & { node: CanvasNode }
function useNodeForm({ workspaceId, canvas, node, projects, disabled }: FormProps) {
  const kind = nodeKind(node)
  const media = kind === 'video' || kind === 'image'
  const [draft, setDraft] = useState(nodeDraft(node))

  const [selection, setSelection] = useState('')
  const [projectId, setProject] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Awaited<ReturnType<typeof runNode>>>()
  const profiles = useProfiles(workspaceId, kind, setError)
  const profile = profiles.find((p) => p.profileKey === selection)
  const plan = preview(canvas, node, draft, profile)
  async function submit() {
    if (!profile || busy || disabled || typeof plan === 'string') return
    setBusy(true)
    setError('')
    try {
      setResult(
        await runNode({ workspaceId, canvas, nodeId: node.id, draft, profile, projectId }, result?.id),
      )
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return {
    node,
    projects,
    media,
    draft,
    profiles,
    selection,
    projectId,
    busy,
    error,
    result,
    plan,
    profile,
    submit,
    locked: disabled || busy,
    changeDraft: (value: string) => {
      setDraft(value)
      setResult(undefined)
      setError('')
    },
    selectModel: (value: string) => {
      setSelection(value)
      setResult(undefined)
      setError('')
    },
    selectProject: (value: string) => {
      setProject(value)
      setResult(undefined)
      setError('')
    },
  }
}
type FormState = ReturnType<typeof useNodeForm>
function NodeForm(props: FormProps) {
  const state = useNodeForm(props)
  const {
    node,
    projects,
    media,
    draft,
    profiles,
    selection,
    projectId,
    locked,
    changeDraft,
    selectModel,
    selectProject,
  } = state
  return (
    <div className={styles.fieldGroup}>
      <div className={styles.inlineControls}>
        <label>
          模型档案{' '}
          <select
            className={styles.select}
            value={selection}
            disabled={locked}
            onChange={(e) => selectModel(e.target.value)}
          >
            <option value="">选择已授权模型</option>
            {profiles.map((p) => (
              <option key={p.profileKey} value={p.profileKey}>
                {p.displayName} · {p.modelId} v{p.configVersion}
              </option>
            ))}
          </select>
        </label>
        {media ? (
          <ProjectSelect projects={projects} id={projectId} disabled={locked} change={selectProject} />
        ) : null}
      </div>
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
      <NodePreview state={state} />
      <NodeActions state={state} />
      <SaveText {...props} state={state} />
    </div>
  )
}
function ProjectSelect({
  projects,
  id,
  disabled,
  change,
}: {
  projects: Props['projects']
  id: string
  disabled: boolean
  change: (value: string) => void
}) {
  return (
    <label>
      归档项目{' '}
      <select
        className={styles.select}
        disabled={disabled}
        value={id}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">选择可写项目</option>
        {projects
          .filter((p) => p.canWrite)
          .map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
      </select>
    </label>
  )
}
function NodePreview({ state }: { state: FormState }) {
  const { plan } = state
  if (typeof plan === 'string') return <p role="alert">{plan}</p>
  const details = describeRequest(plan.body)
  return (
    <>
      <div className={styles.inlineControls}>
        <strong>连线输入</strong>
        {plan.inputs.map((n) => (
          <span key={n.id} className={styles.versionBadge}>
            {n.title} · {n.id}
          </span>
        ))}
      </div>
      <div className={styles.status}>
        下发文本{'\n'}
        {field(asRecord(plan.body.parameters)?.prompt) || plan.prompt}
      </div>

      <span className={styles.hint}>{details}</span>
    </>
  )
}
function NodeActions({ state }: { state: FormState }) {
  const { locked, busy, profile, plan, media, projectId, submit, error, result } = state
  return (
    <div>
      <div className={styles.inlineControls}>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={locked || !profile || typeof plan === 'string' || (media && !projectId)}
          onClick={() => void submit()}
        >
          {busy ? '请求中…' : result ? '查询原单' : '提交生成'}
        </button>
        <span className={styles.hint}>使用工作空间预算，相同输入复用原单</span>
      </div>
      {error ? (
        <p role="alert" className={styles.status} data-state="error">
          {error}
        </p>
      ) : null}
      {result ? (
        <div role="status" className={styles.status}>
          任务 {result.id} · {result.status}
          {'\n'}
          {result.output}
        </div>
      ) : null}
    </div>
  )
}

export function CanvasNodeGeneration(props: Props) {
  const nodes = props.canvas.document.nodes.filter((n) =>
    ['config', 'text', 'video', 'image', 'audio'].includes(n.type),
  )
  const [id, select] = useState('')
  const selected = nodes.find((n) => n.id === id)
  if (!nodes.length) return null
  return (
    <section className={styles.subPanel} data-testid="canvas-node-generation">
      <h3>连线生成</h3>
      <label>
        生成节点{' '}
        <select className={styles.select} value={id} onChange={(e) => select(e.target.value)}>
          <option value="">选择画布节点</option>
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title} · {n.type} · {n.id}
            </option>
          ))}
        </select>
      </label>
      {selected ? <NodeForm key={id} {...props} node={selected} /> : null}
    </section>
  )
}

function useProfiles(workspaceId: string, kind: string, setError: (e: string) => void) {
  const [profiles, setProfiles] = useState<ModelCapability[]>([])
  useEffect(() => {
    let active = true
    void nodeProfiles(workspaceId, kind)
      .then((list) => {
        if (active) setProfiles(list)
      })
      .catch((e: unknown) => {
        if (active) setError(message(e))
      })
    return () => {
      active = false
    }
  }, [workspaceId, kind, setError])
  return profiles
}

function SaveText({ workspaceId, canvas, node, state, onSaved }: FormProps & { state: FormState }) {
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const { result, plan } = state
  if (!result || result.status !== 'succeeded' || typeof plan === 'string' || plan.kind !== 'text')
    return null
  if (canvas.document.nodes.some((n) => n.metadata.generationInvocationId === result.id))
    return <span>已保存到画布</span>
  async function save() {
    if (!result || typeof plan === 'string') return
    setSaving(true)
    try {
      const doc = appendTextResult(canvas.document, node, result, plan.prompt)
      const saved = await saveCanvasDocument(workspaceId, canvas.id, canvas.version, doc)
      if (!saved.ok) throw new Error(saved.error.message)
      await onSaved()
    } catch (e) {
      setFailure(message(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <div>
      <button
        type="button"
        className={styles.button}
        disabled={state.locked || saving}
        onClick={() => void save()}
      >
        保存为相连节点
      </button>
      {failure ? <p role="alert">{failure}</p> : null}
    </div>
  )
}

function describeRequest(body: Record<string, unknown>) {
  const speech = asRecord(body.synthesis)
  if (speech) return '音色 ' + field(speech.voice) + ' · 语速 ' + Number(speech.rate)
  if (!body.kind) return ''
  const parameters = asRecord(body.parameters)
  const duration = parameters?.durationSec ?? parameters?.duration
  return [
    field(body.aspectRatio),
    field(body.resolution),
    Number(body.count) + ' 份',
    duration ? Number(duration) + ' 秒' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
