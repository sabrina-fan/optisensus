import { fetchModelCapabilities, modelSettingsBase } from '../../../lib/model-settings-client.ts'
import { listRemakeProjects } from '../../../lib/remake-client.ts'
import { useEffect, useState } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import type { Data } from './use-media-chat.ts'
import type { mediaTool } from './media-tools.ts'
import { visionChoice } from './VideoAnalysis.tsx'
import { IMAGE_CREATION_MAX_COUNT } from '../../../lib/image-creation-model.ts'
import { generationChoices } from './generation-choices.ts'

async function standardChoices(workspaceId: string, purpose?: string) {
  if (!purpose) return []
  const options = await fetchModelCapabilities(modelSettingsBase(workspaceId, 'ic'), purpose)
  const available = options.filter((m) => m.available && m.purpose === purpose)
  return purpose === 'text.generate'
    ? available.flatMap(visionChoice)
    : available.map((m) => ({ id: m.profileKey, name: m.profileKey + ' · ' + m.modelId }))
}

export type Choice = {
  id: string
  name: string
  expectedModel?: { modelId: string; configVersion: number }
  splitCount?: number
  vision?: { modelId: string; configVersion: number }
}
export function useChoices(workspaceId: string, tool: ReturnType<typeof mediaTool>, args: Data) {
  const { voice, count } = args
  const purpose = tool?.purpose
  const kind = tool?.generation
  const edit = tool?.name === 'edit_image'
  const [projects, setProjects] = useState<Choice[]>([])
  const [models, setModels] = useState<Choice[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function load() {
      const list = await listRemakeProjects(workspaceId)
      if (!list.ok) throw Error()
      const choices =
        kind && purpose
          ? await generationChoices(workspaceId, purpose, kind, { voice, count, edit })
          : await standardChoices(workspaceId, purpose)
      if (!active) return
      const writable = list.value.projects.filter((p) => p.canWrite)
      setProjects(writable)
      setModels(choices)
      if (!writable.length) setError('没有可写项目，无法执行。')
      else if (purpose && !choices.length)
        setError(
          kind === 'audio'
            ? '没有匹配的已授权音色，请在提问中明确指定可用音色。'
            : '没有已授权的可用模型，无法执行。',
        )
    }
    void load().catch(() => {
      if (active) setError('无法加载项目或模型授权，请刷新后重试。')
    })
    return () => {
      active = false
    }
  }, [workspaceId, purpose, kind, voice, count, edit])
  if (kind === 'image' && typeof count === 'number' && count > IMAGE_CREATION_MAX_COUNT)
    return {
      projects,
      models,
      error:
        error || '单笔最多 ' + IMAGE_CREATION_MAX_COUNT + ' 张，不会自动拆单。可选草稿或另行确认逐张计费。',
    }
  return { projects, models, error }
}
export function Select({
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
export function RecoverySummary({ choices, body }: { choices: ReturnType<typeof useChoices>; body: Data }) {
  if (!body.projectId) return null
  const project = choices.projects.find((c) => c.id === body.projectId)
  return (
    <p>
      原项目 · {project?.name ?? '请核对项目授权'} <PinnedModel choices={choices} body={body} />
      {typeof body.frameCount === 'number' && typeof body.frameIntervalMs === 'number'
        ? String(body.frameCount) + ' 帧，每 ' + String(body.frameIntervalMs) + ' 毫秒采样一次'
        : null}
    </p>
  )
}

function PinnedModel({ choices, body }: { choices: ReturnType<typeof useChoices>; body: Data }) {
  const generation = asRecord(body.expectedModel)
  if (generation)
    return (
      <>
        {body.generationMode === 'draft' ? '仅草稿' : '调用模型 · 可能计费'} · {String(body.profileKey)} ·{' '}
        {String(generation.modelId)} · v{String(generation.configVersion)}
      </>
    )
  const pinned = asRecord(body.visionModel)
  if (pinned)
    return (
      String(pinned.modelId) +
      ' · v' +
      String(pinned.configVersion) +
      (pinned.review ? ' · 允许补查一次' : ' · 不补查')
    )
  return choices.models.find((c) => c.id === body.profileKey)?.name
}

function validGenerationPin(value: unknown) {
  const model = asRecord(value)
  return (
    !!model &&
    Object.keys(model).length === 2 &&
    typeof model.modelId === 'string' &&
    Number.isSafeInteger(model.configVersion) &&
    Number(model.configVersion) > 0
  )
}

export function matchesRecovery(
  tool: ReturnType<typeof mediaTool>,
  decision: { action: string; body: Data },
  version: number | undefined,
  count?: unknown,
) {
  const { body } = decision
  // 读入会话时已核对 turnKey，此处仅校验原决定与当前工具是否相符。
  if (decision.action === 'reject') return Object.keys(body).length === 1
  if (!tool?.generation)
    return !('generationMode' in body || 'expectedModel' in body || 'confirmedCount' in body)
  if (tool.generation === 'video') return validVideoRecovery(body, version)
  if (body.generationMode === 'split')
    return tool.generation === 'image' && splitDecision(body, version, count)
  return !('confirmedCount' in body) && validGenerationDecision(body, version)
}

function validVideoRecovery(body: Data, version: number | undefined) {
  if (body.generationMode === 'draft') return validGenerationDecision(body, version)
  return (
    body.generationMode === 'recover' &&
    validGenerationDecision({ ...body, generationMode: 'execute' }, version)
  )
}
function splitDecision(body: Data, version: number | undefined, count: unknown) {
  const { confirmedCount, ...rest } = body
  return (
    typeof count === 'number' &&
    Number.isInteger(count) &&
    count > 1 &&
    count <= 15 &&
    confirmedCount === count &&
    validGenerationDecision({ ...rest, generationMode: 'execute' }, version)
  )
}
function validGenerationDecision(body: Data, version: number | undefined) {
  return (
    Object.keys(body).length === 6 &&
    body.expectedVersion === version &&
    typeof body.projectId === 'string' &&
    typeof body.profileKey === 'string' &&
    (body.generationMode === 'draft' || body.generationMode === 'execute') &&
    validGenerationPin(body.expectedModel)
  )
}
