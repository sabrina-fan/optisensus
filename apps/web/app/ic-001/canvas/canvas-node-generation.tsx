'use client'
import { VideoOrderHistory } from '../../../lib/VideoOrderHistory.tsx'
import { NodeSettings, useNodeEdits, type NodeEdit } from './canvas-node-settings.tsx'
import { NodeWorkflow } from './NodeWorkflow.tsx'
import { NodePromptField } from './NodePromptField.tsx'
import { useProfiles, useNodePrompt } from './use-node-prompt.ts'
import { NodeRecovery } from './NodeRecovery.tsx'
import { useSubmission } from './use-node-submission.ts'
import { useState } from 'react'
import type { CanvasProject, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { ImageProfile as ModelCapability } from '../../../lib/image-creation-capabilities.ts'
import {
  ImageBatchActions,
  ImageOptions,
  useImageCounts,
  previewMetadata,
} from './CanvasImageBatchActions.tsx'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import { checkFramePlan } from './canvas-video-frames.tsx'
import { VideoSettings, ModelSelect } from './canvas-node-options.tsx'
import { describeRequest, nodeRequest, supportsVision, type VideoOptions } from './canvas-node-request.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { field, nodeKind, planNode, textTargetCount } from './canvas-node-plan.ts'
import { nodeErrorMessage as message, saveNodeText, type NodeRun } from './canvas-node-client.ts'
import styles from './CanvasArchive.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  projects: readonly CanvasProjectOption[]
  disabled: boolean
  onSaved: (writtenVersion?: number | readonly number[]) => void | Promise<void>
}

function preview(
  canvas: CanvasProject,
  node: CanvasNode,
  draft: string,
  profile: ModelCapability | undefined,
  {
    systemPrompt,
    textCount,
    imageCount,
    videoOptions,
  }: { systemPrompt: string; textCount: number; imageCount: number; videoOptions: VideoOptions },
) {
  try {
    const plan = planNode(canvas.document, node.id, draft)
    const vision = plan.kind === 'text' && plan.references.length > 0
    const selected = vision && profile && !supportsVision(profile) ? undefined : profile
    if (plan.kind === 'video' && selected) checkFramePlan(plan, selected)
    const meta = previewMetadata(node, plan.kind, imageCount)
    const body = selected ? nodeRequest(plan, meta, selected, systemPrompt, videoOptions) : {}
    return { ...plan, body, vision, targets: textTargetCount(node, textCount) }
  } catch (error) {
    return message(error)
  }
}

function modelSelection(
  plan: ReturnType<typeof preview>,
  available: ModelCapability[],
  selection: string,
  { kind, projects, projectId }: { kind: string; projects: Props['projects']; projectId: string },
) {
  const vision = typeof plan !== 'string' && plan.vision
  const profiles = vision ? available.filter(supportsVision) : available
  const profile = profiles.find((p) => p.profileKey === selection)
  const media = vision || kind === 'audio' || kind === 'video' || kind === 'image'
  const project = media ? (projects.find((p) => p.id === projectId && p.canWrite)?.id ?? '') : ''
  return { vision, profiles, profile, media, project }
}
type FormProps = Props & { node: CanvasNode; edit: NodeEdit }
function useNodeForm({ onSaved, edit, workspaceId, canvas, node, projects, disabled }: FormProps) {
  const kind = nodeKind(node)
  const { draft, changeDraft: setDraft, selection, select: setSelection } = edit

  const [systemPrompt, setSystem] = useState('')
  const [textCount, setCount] = useState(Number(node.metadata.count ?? 1))
  const [videoOptions, setVideoOptions] = useState<VideoOptions>({})
  const [projectId, setProject] = useState(() => initialProject(kind, projects))
  const { busy, setBusy, error, result, submit, setError, change } = useSubmission(disabled)
  const available = useProfiles(workspaceId, kind, setError, message)
  const chosen = available.find((p) => p.profileKey === selection)
  const counts = useImageCounts(node, kind, chosen)
  const options = { systemPrompt, textCount, videoOptions, ...counts.options }
  const source = preview(canvas, node, draft, chosen, options)
  const scope = { kind, projects, projectId }
  const { vision, profiles, profile, media, project } = modelSelection(source, available, selection, scope)
  const context = { ...target(workspaceId, canvas, node.id, project, onSaved), draft, ...options }
  const request = typeof source === 'string' ? undefined : source.body
  const { run, effectiveSystem, issue, saved } = useNodePrompt(context, profile, kind, request)
  const plan = effectiveSystem
    ? preview(canvas, node, draft, profile, { ...options, systemPrompt: effectiveSystem })
    : source
  return {
    node,
    counts,
    changeTotal: change(counts.setTotal),
    saved,
    setBusy,
    projects,
    media,
    vision,
    draft,
    profiles,
    selection: profile?.profileKey ?? '',
    projectId: project,
    busy,
    error: issue || error,
    result: error ? undefined : result,
    plan,
    profile,
    submit: (again = false) => submit(submission(run, typeof plan === 'string', again)),
    locked: disabled || busy,
    run,
    ...options,
    effectiveSystem,
    kind,
    changeDraft: change(setDraft),
    changeVideo: change(setVideoOptions),
    selectModel: change((key: string) => {
      setSelection(key)
      setVideoOptions({})
    }),
    selectProject: change(setProject),
    changeSystem: change(setSystem),
    changeCount: change(setCount),
  }
}
type FormState = ReturnType<typeof useNodeForm>
function NodeForm(props: FormProps) {
  const [saving, setSaving] = useState(false)
  const [editingFrames, editFrames] = useState(false)
  const disabled = props.disabled || saving
  const state = useNodeForm({ ...props, canvas: props.edit.canvas, disabled: disabled || editingFrames })
  const blocked = disabled || props.edit.dirty
  const actions = props.edit.dirty ? { ...state, locked: true } : state
  return (
    <div className={styles.fieldGroup}>
      <NodeSettings {...props} profile={state.profile} locked={state.locked} setSaving={setSaving} />
      <ModelSelect state={state} />
      <NodePromptField
        {...props}
        disableSave={props.edit.dirty}
        projectId={state.projectId}
        draft={state.draft}
        locked={state.locked}
        changeDraft={state.changeDraft}
        saving={saving}
        setSaving={setSaving}
      />
      {state.kind === 'image' ? (
        <ImageOptions counts={state.counts} locked={state.locked} change={state.changeTotal} />
      ) : null}
      {state.kind === 'text' ? <TextOptions state={state} /> : null}
      <VideoSettings {...props} state={state} disabled={blocked} onDirty={editFrames} />
      {!editingFrames && <NodePreview state={state} />}
      {state.kind === 'video' && state.projectId && (
        <VideoOrderHistory workspaceId={props.workspaceId} projectId={state.projectId} />
      )}
      <NodeActions state={actions} />
      <SaveText {...props} state={state} />
    </div>
  )
}
function TextOptions({ state }: { state: FormState }) {
  return (
    <>
      <label>
        系统提示词（可选）
        <textarea
          className={styles.select}
          rows={2}
          disabled={state.locked}
          value={state.systemPrompt}
          onChange={(e) => state.changeSystem(e.target.value)}
        />
      </label>
      {state.node.type === 'config' ? (
        <label>
          生成文本数量（每份单独计费）
          <input
            className={styles.select}
            type="number"
            min={1}
            max={15}
            value={state.textCount || ''}
            disabled={state.locked}
            onChange={(e) => state.changeCount(Number(e.target.value))}
          />
        </label>
      ) : null}
    </>
  )
}
function NodePreview({ state }: { state: FormState }) {
  const { plan } = state
  if (typeof plan === 'string') return <p role="alert">{plan}</p>
  const details = (state.counts.orders?.split ? '每笔 ' : '') + describeRequest(plan.body)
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
      {state.kind === 'text' && state.effectiveSystem ? (
        <div className={styles.status}>
          system{'\n'}
          {state.effectiveSystem}
        </div>
      ) : null}
      <div className={styles.status}>
        下发文本{'\n'}
        {field(asRecord(plan.body.parameters)?.prompt) || plan.prompt}
      </div>

      {plan.vision ? (
        <div className={styles.status}>
          {state.profiles.length === 0 ? '需要同时支持文本生成和看图的授权档案。' : null}
          {plan.references.map((ref, i) => '图片' + (i + 1) + ' · ' + ref.versionId).join('、')}
        </div>
      ) : null}
      <span className={styles.hint}>{details}</span>
    </>
  )
}
function targetLabel(plan: FormState['plan']) {
  return typeof plan !== 'string' && plan.targets > 1 ? ' × ' + plan.targets : null
}
function NodeActions({ state }: { state: FormState }) {
  if (!state.counts.orders?.split) return <SingleActions state={state} />
  const { saved, run, projectId, locked, setBusy, plan, error } = state
  if (!run || !saved?.actor || !saved.source || !projectId || typeof plan === 'string')
    return error ? <p role="alert">{error}</p> : null
  return (
    <ImageBatchActions
      key={saved.source}
      source={saved.source}
      actor={saved.actor}
      run={run}
      locked={locked}
      setBusy={setBusy}
    />
  )
}
function SingleActions({ state }: { state: FormState }) {
  const { busy, plan, media, submit, error, result } = state
  const disabled = cannotSubmit(state)
  return (
    <div role="group" aria-label="当前节点生成任务">
      <div className={styles.inlineControls}>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={disabled}
          onClick={() => void submit()}
        >
          {busy ? '请求中…' : result ? '查询原单' : '提交生成'}
          {targetLabel(plan)}
        </button>
        {media && state.kind !== 'text' && (
          <button
            type="button"
            className={styles.button}
            disabled={disabled}
            onClick={() => void submit(true)}
          >
            重新生成
          </button>
        )}
        <span className={styles.hint}>费用待核，相同输入复用原单</span>
      </div>
      {error ? (
        <p role="alert" className={styles.status} data-state="error">
          {error}
        </p>
      ) : null}
      {result?.map((item) => (
        <div key={item.id} role="status" className={styles.status}>
          任务 {item.id} · {item.status}
          {'\n'}
          {item.output}
        </div>
      ))}
    </div>
  )
}

export function CanvasNodeGeneration(props: Props) {
  const { version } = props.canvas
  const [write, setWrite] = useState<{ key: number; from: number; to: number }>()
  // 仅在本次任务逐笔连续写回时保留表单。其他版本仍从文档重新读取。
  const key = write && (version === write.from || version === write.to) ? write.key : version
  function onSaved(writtenVersion?: number | readonly number[]) {
    const versions = typeof writtenVersion === 'number' ? [writtenVersion] : writtenVersion
    const last = versions?.at(-1)
    if (last && versions?.every((value, index) => value === version + index + 1))
      setWrite({ key, from: version, to: last })
    return props.onSaved()
  }
  // 自动恢复覆盖整张画布，独立于当前所选节点的分张回执。
  return (
    <NodeRecovery {...props}>
      <GenerationPanel key={key} {...props} onSaved={onSaved} />
    </NodeRecovery>
  )
}
function GenerationPanel(props: Props) {
  const [id, select] = useState('')
  const editFor = useNodeEdits(props.canvas)
  const nodes = props.canvas.document.nodes.filter((n) =>
    ['config', 'text', 'video', 'image', 'audio'].includes(n.type),
  )
  const selected = nodes.find((n) => n.id === id)
  const edit = selected && editFor(selected)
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
      {edit && !edit.node.metadata.workflowRef ? (
        <NodeForm key={JSON.stringify([id, edit.mode])} {...props} node={edit.node} edit={edit} />
      ) : null}
      {edit && <NodeWorkflow key={id} {...props} edit={edit} />}
    </section>
  )
}

function SaveText({ canvas, node, state, onSaved }: FormProps & { state: FormState }) {
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const { result } = state
  if (!result || state.error || result.some((r) => r.status !== 'succeeded') || state.kind !== 'text')
    return null
  if (result.every((r) => canvas.document.nodes.some((n) => n.metadata.generationInvocationId === r.id)))
    return <span>已保存到画布</span>
  async function save() {
    if (!result || !state.run) return
    setSaving(true)
    try {
      await saveNodeText(state.run, result)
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
        {node.type === 'text' && !field(node.metadata.content).trim() ? '写回当前节点' : '保存为相连节点'}
      </button>
      {failure ? <p role="alert">{failure}</p> : null}
    </div>
  )
}

function target(
  workspaceId: string,
  canvas: CanvasProject,
  nodeId: string,
  projectId: string,
  onWritten: Props['onSaved'],
) {
  return { workspaceId, canvas, nodeId, projectId, onWritten, writeback: true }
}
function initialProject(kind: string, projects: Props['projects']) {
  const writable = projects.filter((p) => p.canWrite)
  return kind === 'audio' && writable.length === 1 ? writable[0]!.id : ''
}
function submission(run: NodeRun | undefined, invalid: boolean, again: boolean) {
  if (!run || invalid) return
  return again ? { ...run, regeneration: crypto.randomUUID() } : run
}
function cannotSubmit({ locked, run, profile, plan, media, projectId }: FormState) {
  return locked || !run || !profile || typeof plan === 'string' || (media && !projectId)
}
