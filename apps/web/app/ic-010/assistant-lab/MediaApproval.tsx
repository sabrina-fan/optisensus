import { VideoSummary, visionChoice, VideoReview } from './VideoAnalysis.tsx'
import { useEffect, useState } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import { fetchModelCapabilities, modelSettingsBase } from '../../../lib/model-settings-client.ts'
import { listRemakeProjects } from '../../../lib/remake-client.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { useMediaChat, Data } from './use-media-chat.ts'
import { mediaTool } from './media-tools.ts'
import styles from './Media.module.css'
import lab from './AssistantLab.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  state: ReturnType<typeof useMediaChat>
  allowed: string[]
  canWrite: boolean
}
type Choice = { id: string; name: string; vision?: { modelId: string; configVersion: number } }
function useChoices(workspaceId: string, purpose?: string) {
  const [projects, setProjects] = useState<Choice[]>([])
  const [models, setModels] = useState<Choice[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function load() {
      const list = await listRemakeProjects(workspaceId)
      if (!list.ok) throw Error()
      const options = purpose
        ? await fetchModelCapabilities(modelSettingsBase(workspaceId, 'ic'), purpose)
        : []
      if (!active) return
      const available = options.filter((m) => m.available && m.purpose === purpose)
      const writable = list.value.projects.filter((p) => p.canWrite)
      setProjects(writable)
      const choices =
        purpose === 'text.generate'
          ? available.flatMap(visionChoice)
          : available.map((m) => ({ id: m.profileKey, name: m.profileKey + ' · ' + m.modelId }))
      setModels(choices)
      if (!writable.length) setError('没有可写项目，无法执行。')
      else if (purpose && !choices.length) setError('没有已授权的可用模型，无法执行。')
    }
    void load().catch(() => {
      if (active) setError('无法加载项目或模型授权，请刷新后重试。')
    })
    return () => {
      active = false
    }
  }, [workspaceId, purpose])
  return { projects, models, error }
}
function Select({
  label,
  choices,
  testId,
  onChange,
  value,
}: {
  label: string
  choices: Choice[]
  testId: string
  onChange: (v: string) => void
  value: string
}) {
  return (
    <label>
      {label}
      <select data-testid={testId} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">请选择</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )
}
function markupImages(args: Data) {
  const files = asRecord(args.files) ?? {}
  const names = new Set<string>()
  for (const file of Object.values(files)) {
    if (typeof file === 'string')
      for (const match of file.matchAll(/src=["'](?:\.\/)?([\w-]+\.(?:png|jpe?g|webp))["']/gu))
        names.add(match[1]!)
  }
  return [...names]
}
function useApproval(props: Props) {
  const { state, workspaceId } = props
  const { args, tool, turnKey, expectedVersion } = requestInfo(state)
  const [projectId, project] = useState('')
  const [profileKey, model] = useState('')
  const [frames, setFrames] = useState('')
  const [interval, setIntervalMs] = useState('')
  const [images, setImages] = useState<Record<string, string>>({})
  const [analysisTurnKey, analysis] = useState('')
  const choices = useChoices(workspaceId, tool?.purpose)
  const { depth, markup, remake, names } = optionsFor(tool, args)
  const analyses = analysisOptions(state, projectId, args)
  const [review, setReview] = useState(false)
  const vision = choices.models.find((item) => item.id === profileKey)?.vision
  const body = {
    turnKey,
    expectedVersion,
    ...(vision ? { visionModel: { ...vision, review } } : {}),
    projectId,
    ...(tool?.purpose ? { profileKey } : {}),
    ...(depth ? { frameCount: Number(frames), frameIntervalMs: Number(interval) } : {}),
    ...(markup ? { images } : {}),
    ...(remake ? { analysisTurnKey } : {}),
  }
  const ready = approvalReady(tool, body, names, images)
  return {
    body,
    review,
    setReview,
    tool,
    args,
    project: (id: string) => {
      project(id)
      analysis('')
    },
    model,
    setFrames,
    setIntervalMs,
    frames,
    interval,
    images,
    setImages,
    analysis,
    analyses,
    choices,
    depth,
    remake,
    names,
    ready,
  }
}
function analysisOptions(state: Props['state'], projectId: string, args: Data) {
  const list = state.history?.turns ?? []
  return list.flatMap((turn, i) => {
    const a = turn.analysis
    if (!a || a.projectId !== projectId || asRecord(turn.tool?.result)?.nodeId !== args.referenceNodeId)
      return []
    return [{ id: a.key, name: '第 ' + (i + 1) + ' 轮 · ' + turn.question.slice(0, 40) }]
  })
}
function optionsFor(tool: ReturnType<typeof mediaTool>, args: Data) {
  const depth = tool?.purpose === 'vision.depth'
  const markup = tool?.name === 'hypit_build_svml'
  const remake = tool?.name === 'popost_remake'
  const names = markup ? markupImages(args) : []
  return { depth, markup, remake, names }
}
function Options({ values: v, props }: { values: ReturnType<typeof useApproval>; props: Props }) {
  const pictures = pictureOptions(props)
  return (
    <div className={styles.fields}>
      <Select
        label="素材所属或引用项目"
        testId="media-project"
        value={v.body.projectId}
        choices={v.choices.projects}
        onChange={v.project}
      />
      {v.tool?.purpose ? (
        <Select
          label="计费模型"
          testId="media-model"
          value={v.body.profileKey ?? ''}
          choices={v.choices.models}
          onChange={v.model}
        />
      ) : null}
      {v.tool?.name === 'analyze_video' ? <VideoReview review={v.review} setReview={v.setReview} /> : null}
      <DepthOptions v={v} />
      {v.remake ? (
        <Select
          label="同项目参考片分析回执"
          testId="media-analysis"
          choices={v.analyses}
          value={v.body.analysisTurnKey ?? ''}
          onChange={v.analysis}
        />
      ) : null}
      {v.names.map((n) => (
        <Select
          key={n}
          label={n}
          testId="media-image"
          value={v.images[n] ?? ''}
          choices={pictures}
          onChange={(id) => v.setImages({ ...v.images, [n]: id })}
        />
      ))}
    </div>
  )
}
export function MediaApproval(props: Props) {
  const { state, canvas } = props
  const v = useApproval(props)
  const { tool, args } = v
  const retry = state.cursor?.decision
  const targetName = targetLabel(canvas, args)
  const disabled = state.running || !props.canWrite
  return (
    <div className={styles.card} data-testid="media-approval">
      <Description
        tool={tool}
        args={args}
        targetName={targetName}
        version={v.body.expectedVersion}
        retry={!!retry}
      />
      {retry ? (
        <>
          <p>操作可能已受理。只按原项目、原参数和原请求键重试，不另建任务。</p>
          <RecoverySummary choices={v.choices} body={retry.body} />
          <button
            className={lab.primaryButton}
            disabled={disabled}
            data-testid="media-recover"
            onClick={() => state.decide(retry)}
          >
            {retry.action === 'reject' ? '重试拒绝' : '查回或重试原任务'}
          </button>
        </>
      ) : (
        <Decision props={props} v={v} disabled={disabled} />
      )}
    </div>
  )
}
function requestInfo(state: Props['state']) {
  const tool = mediaTool(state.last?.tool?.name ?? '')
  const args = asRecord(asRecord(state.last?.tool?.result)?.arguments) ?? {}
  return { args, tool, turnKey: state.cursor?.key, expectedVersion: state.last?.canvasVersion }
}

function validOptions(body: Data) {
  if ('profileKey' in body && !body.profileKey) return false
  if ('analysisTurnKey' in body && !body.analysisTurnKey) return false
  if ('frameCount' in body) return Number(body.frameCount) > 0 && Number(body.frameIntervalMs) > 0
  return true
}
function DepthOptions({ v }: { v: ReturnType<typeof useApproval> }) {
  return (
    <>
      {' '}
      {v.depth ? (
        <>
          <label>
            采样帧数
            <input
              type="number"
              min="1"
              data-testid="media-frames"
              value={v.frames}
              onChange={(e) => v.setFrames(e.target.value)}
            />
          </label>
          <label>
            帧间隔（毫秒）
            <input
              type="number"
              min="1"
              data-testid="media-interval"
              value={v.interval}
              onChange={(e) => v.setIntervalMs(e.target.value)}
            />
          </label>
        </>
      ) : null}
    </>
  )
}
function pictureOptions(props: Props) {
  return props.canvas.document.nodes
    .filter((n) => props.allowed.includes(n.id) && n.type === 'image')
    .map((n) => ({ id: n.id, name: n.title }))
}
function Decision({
  props,
  v,
  disabled,
}: {
  props: Props
  v: ReturnType<typeof useApproval>
  disabled: boolean
}) {
  const { canvas, state } = props
  const stale = canvas.version !== state.last?.canvasVersion
  const { tool } = v
  return (
    <>
      <Options values={v} props={props} />
      {v.choices.error ? <p role="alert">{v.choices.error}</p> : null}
      {stale ? <p role="alert">画布已变化，请拒绝旧提案后重新提问。</p> : null}
      <div className={lab.row}>
        <button
          className={lab.primaryButton}
          data-testid="media-confirm"
          disabled={disabled || !v.ready || stale}
          onClick={() => state.decide({ action: 'confirm', body: v.body })}
        >
          确认执行{tool?.purpose ? '并接受计费' : ''}
        </button>
        <button
          className={lab.dangerButton}
          data-testid="media-reject"
          disabled={disabled}
          onClick={() => state.decide({ action: 'reject', body: { turnKey: state.cursor?.key } })}
        >
          拒绝本次操作
        </button>
      </div>
    </>
  )
}

function targetLabel(canvas: CanvasProject, args: Data) {
  const target = canvas.document.nodes.find((n) => n.id === (args.nodeId ?? args.referenceNodeId))
  return target?.title ?? canvas.name
}
function Description({
  tool,
  args,
  targetName,
  version,
  retry,
}: {
  tool: ReturnType<typeof mediaTool>
  args: Data
  targetName: string
  version: number | undefined
  retry: boolean
}) {
  return (
    <>
      {' '}
      <strong>
        {tool?.label} · {retry ? '等待核对回执' : '等待你确认'}
      </strong>
      <p>
        {targetName} · 画布 v{version} {args.language === 'zh' ? ' · 中文' : ''}
      </p>
      <p>{tool?.effect}</p>
      {tool?.name === 'analyze_video' ? <VideoSummary args={args} /> : null}
      {tool?.purpose ? (
        <p className={styles.cost}>
          确认后会调用所选模型，可能产生额外计费。费用按项目和模型配置结算。拒绝不会启动此任务。
        </p>
      ) : null}
      <details>
        <summary>查看本次请求参数</summary>
        <pre>{JSON.stringify(args, null, 2)}</pre>
      </details>
    </>
  )
}
function RecoverySummary({ choices, body }: { choices: ReturnType<typeof useChoices>; body: Data }) {
  if (!body.projectId) return null
  const project = choices.projects.find((c) => c.id === body.projectId)
  const pinned = asRecord(body.visionModel)
  const model = choices.models.find((c) => c.id === body.profileKey)
  return (
    <p>
      原项目 · {project?.name ?? '请核对项目授权'}{' '}
      {pinned
        ? String(pinned.modelId) +
          ' · v' +
          String(pinned.configVersion) +
          (pinned.review ? ' · 允许补查一次' : ' · 不补查')
        : model?.name}
      {typeof body.frameCount === 'number' && typeof body.frameIntervalMs === 'number'
        ? String(body.frameCount) + ' 帧，每 ' + String(body.frameIntervalMs) + ' 毫秒采样一次'
        : null}
    </p>
  )
}

function approvalReady(
  tool: ReturnType<typeof mediaTool>,
  body: Data,
  names: string[],
  images: Record<string, string>,
) {
  return (
    !!tool &&
    (tool.name !== 'analyze_video' || !!body.visionModel) &&
    !!body.projectId &&
    names.every((n) => images[n]) &&
    validOptions(body)
  )
}
