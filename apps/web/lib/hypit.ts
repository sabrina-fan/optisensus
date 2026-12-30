import { listCanvases, type CanvasProjectSummary } from './canvas-archive-client.ts'
import { fetchModelCapabilities, modelSettingsBase } from './model-settings-client.ts'
import type { ModelCapability, ModelParameterField } from './model-settings-model.ts'
import { listPersonalAssets } from './personal-assets-client.ts'
import {
  personalAssetsBasePath,
  type PersonalAssetEntryView,
  type PersonalAssetListResult,
} from './personal-assets-model.ts'
import { isVideoPurpose } from './video-generation-types.ts'
import { fetchVideoAssets, fetchVideoModels } from './video-generation-client.ts'
import { initialVideoDraft, validateVideoDraft, videoPoliciesOf } from './video-generation-model.ts'
import { newVideoIdempotencyKey } from './video-generation-tasks.ts'
import type {
  VideoAsset,
  VideoGenerationRequestBody,
  VideoModelPolicy,
  VideoRegistration,
} from './video-generation-types.ts'
import type { KeyValueStorage } from './hypit-popost-handoff.ts'

export type Source = { assetId: string; versionId: string }
export type Plan = { brief: string; prompt: string; timeline: string; transcript: string; cuts: number[] }
type Task = {
  request: VideoGenerationRequestBody
  id?: string
  status: string
  result?: VideoRegistration | undefined
}
export type Project = { workspaceId: string; projectId: string; storageKey: string; canWrite: boolean }
export type Draft = {
  source: Source | null
  brief: string
  language: string
  mode: string
  vision: string
  director: string
  speech: string
  speechVersion: number | null
  targetSeconds: number
  videoSeconds: number | null
  model: string
  ratio: string
  reference: boolean
  run: string
  plan: Plan | null
  task: Task | null
}
export type Catalog = {
  assets: VideoAsset[]
  personalVideos: PersonalAssetEntryView[]
  profiles: ModelCapability[]
  visionProfiles: ModelCapability[]
  speech: ModelCapability[]
  policies: VideoModelPolicy[]
  canvases: CanvasProjectSummary[]
}
export type HypitPostOptions = { signal?: AbortSignal; timeoutMs?: number }

class HypitApiError extends Error {
  override readonly name = 'HypitApiError'
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const emptyCatalog: Catalog = {
  assets: [],
  personalVideos: [],
  profiles: [],
  visionProfiles: [],
  speech: [],
  policies: [],
  canvases: [],
}

export const initial: Draft = {
  source: null,
  brief: '',
  language: '',
  mode: 'normal',
  vision: '',
  director: '',
  speech: '',
  speechVersion: null,
  targetSeconds: 6,
  videoSeconds: null,
  model: '',
  ratio: '',
  reference: false,
  run: '',
  plan: null,
  task: null,
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function sourceOf(value: unknown): Source | null {
  const raw = record(value)
  if (!raw || typeof raw.assetId !== 'string' || typeof raw.versionId !== 'string') return null
  if (!raw.assetId || !raw.versionId) return null
  return { assetId: raw.assetId, versionId: raw.versionId }
}

function planOf(value: unknown): Plan | null {
  const raw = record(value)
  if (!raw || typeof raw.prompt !== 'string' || typeof raw.timeline !== 'string') return null
  if (typeof raw.transcript !== 'string' || !Array.isArray(raw.cuts)) return null
  const cuts = raw.cuts.filter(
    (entry): entry is number => typeof entry === 'number' && Number.isFinite(entry),
  )
  if (cuts.length !== raw.cuts.length) return null
  return {
    brief: text(raw.brief),
    prompt: raw.prompt,
    timeline: raw.timeline,
    transcript: raw.transcript,
    cuts,
  }
}

function registrationOf(value: unknown): VideoRegistration | undefined {
  const raw = record(value)
  const version = record(raw?.version)
  if (!raw || !version) return undefined
  if (
    typeof raw.index !== 'number' ||
    typeof raw.assetId !== 'string' ||
    typeof raw.assetName !== 'string' ||
    typeof version.versionId !== 'string'
  ) {
    return undefined
  }
  return value as VideoRegistration
}

function taskOf(value: unknown): Task | null {
  const raw = record(value)
  const request = record(raw?.request)
  if (
    !raw ||
    !request ||
    !isVideoPurpose(request.purpose) ||
    request.kind !== 'video' ||
    typeof raw.status !== 'string'
  )
    return null
  const result = registrationOf(raw.result)
  return {
    request: request as VideoGenerationRequestBody,
    status: raw.status,
    ...(typeof raw.id === 'string' && raw.id ? { id: raw.id } : {}),
    ...(result ? { result } : {}),
  }
}

export function migrateDraft(value: unknown): Draft {
  const raw = record(value) ?? {}
  const targetSeconds = finite(raw.targetSeconds) ?? finite(raw.seconds) ?? initial.targetSeconds
  const videoSeconds = finite(raw.videoSeconds) ?? null
  return {
    source: sourceOf(raw.source),
    brief: text(raw.brief),
    language: text(raw.language, initial.language),
    mode: ['normal', 'detailed', 'original'].includes(text(raw.mode)) ? text(raw.mode) : initial.mode,
    vision: text(raw.vision),
    director: text(raw.director),
    speech: text(raw.speech),
    speechVersion: finite(raw.speechVersion) ?? null,
    targetSeconds,
    videoSeconds,
    model: text(raw.model),
    ratio: text(raw.ratio),
    reference: raw.reference === true,
    run: text(raw.run),
    plan: planOf(raw.plan),
    task: taskOf(raw.task),
  }
}

export function readDraft(key: string, storage: KeyValueStorage = localStorage): Draft {
  try {
    return migrateDraft(JSON.parse(storage.getItem(key) ?? 'null'))
  } catch {
    return initial
  }
}

export function saveDraft(key: string, draft: Draft, storage: KeyValueStorage = localStorage): void {
  try {
    storage.setItem(key, JSON.stringify(draft))
  } catch {
    // 本地草稿保存失败不阻断当前页面操作。
  }
}

function personalVideosOf(result: PersonalAssetListResult | null): PersonalAssetEntryView[] {
  if (!result) return []
  return result.entries.filter(
    (entry) =>
      entry.kind === 'video' &&
      entry.file !== null &&
      entry.file.contentType.toLowerCase().startsWith('video/') &&
      entry.file.assetVersionId.length > 0,
  )
}

export async function catalog({ workspaceId, projectId }: Project): Promise<Catalog> {
  const base = modelSettingsBase(workspaceId, 'ic')
  const [assets, profiles, speech, models, canvases, personal] = await Promise.all([
    fetchVideoAssets(workspaceId, projectId),
    fetchModelCapabilities(base, 'text.generate'),
    fetchModelCapabilities(base, 'speech.transcribe').catch(() => []),
    fetchVideoModels(workspaceId).catch(() => []),
    listCanvases(workspaceId),
    listPersonalAssets(personalAssetsBasePath(workspaceId)).catch(() => null),
  ])
  const availableProfiles = profiles.filter((profile) => profile.available)
  return {
    assets: assets.filter((asset) => asset.contentType.startsWith('video/') && asset.status === 'active'),
    personalVideos: personalVideosOf(personal?.ok ? personal.data : null),
    profiles: availableProfiles,
    visionProfiles: availableProfiles.filter((profile) => profile.capabilities.includes('vision.analyze')),
    speech: speech.filter((profile) => profile.available),
    policies: videoPoliciesOf(models).filter((policy) => policy.profile.available),
    canvases: canvases.ok ? canvases.value : [],
  }
}

export function filterSourceChoices(items: Catalog, keyword: string) {
  const needle = keyword.trim().toLowerCase()
  const matches = (values: string[]) =>
    needle.length === 0 || values.some((value) => value.toLowerCase().includes(needle))
  return {
    project: items.assets.filter((asset) => matches([asset.name, asset.fileName, asset.category])),
    personal: items.personalVideos.filter((entry) =>
      matches([entry.title, entry.file?.fileName ?? '', entry.category ?? '', ...entry.tags]),
    ),
  }
}

async function readResponse(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text()
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return record(parsed) ?? {}
  } catch {
    return response.ok ? {} : { message: raw.slice(0, 500) }
  }
}

export async function post<T>(
  project: Project,
  path: string,
  body: unknown,
  options: HypitPostOptions = {},
): Promise<T> {
  const base = modelSettingsBase(project.workspaceId, 'ic').replace(/\/models$/u, '')
  const url = base + '/projects/' + encodeURIComponent(project.projectId) + '/hypit/' + path
  const timeout = AbortSignal.timeout(options.timeoutMs ?? (path === 'analyze' ? 360_000 : 120_000))
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  })
  const data = await readResponse(response)
  if (!response.ok) {
    const message = typeof data.message === 'string' ? data.message : '请求失败，请重试'
    const code = typeof data.code === 'string' ? data.code : 'HTTP_' + response.status
    throw new HypitApiError(message, response.status, code)
  }
  return data as T
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

export function isTerminalHypitFailure(error: unknown): boolean {
  if (!(error instanceof HypitApiError) || error.code === 'HYPIT_MODEL_UNAVAILABLE') return false
  return [400, 401, 403, 404, 410, 422].includes(error.status)
}

function durationField(policy: VideoModelPolicy | undefined): ModelParameterField | undefined {
  return policy?.profile.parameters.duration ?? policy?.profile.parameters.durationSec
}

function positiveInteger(value: unknown): number | null {
  const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

function durationInRange(field: ModelParameterField, value: number): boolean {
  if (!Number.isFinite(value) || value <= 0) return false
  if (field.type === 'integer' && !Number.isSafeInteger(value)) return false
  return (field.min === undefined || value >= field.min) && (field.max === undefined || value <= field.max)
}

export function videoDurationValues(policy: VideoModelPolicy | undefined): number[] {
  const field = durationField(policy)
  if (field?.type !== 'enum' || !field.enum) return []
  return [
    ...new Set(
      field.enum.flatMap((entry) => {
        const value = positiveInteger(entry)
        return value === null ? [] : [value]
      }),
    ),
  ]
}

function durationAllowed(field: ModelParameterField, raw: string): boolean {
  if (field.type === 'enum') return field.enum?.includes(raw) ?? false
  return durationInRange(field, Number(raw))
}

function numericDefault(field: ModelParameterField): number | null {
  const minimum = Math.max(1, Math.ceil(field.min ?? 1))
  const maximum = Math.floor(field.max ?? minimum)
  return maximum >= minimum ? minimum : null
}

export function defaultVideoSeconds(policy: VideoModelPolicy | undefined): number | null {
  const field = durationField(policy)
  if (!field) return null
  const defaultValue = positiveInteger(field.default)
  if (defaultValue !== null && durationAllowed(field, String(defaultValue))) return defaultValue
  const values = videoDurationValues(policy)
  if (values.length > 0) return values[0] ?? null
  return field.type === 'integer' || field.type === 'number' ? numericDefault(field) : null
}

export function selectVideoModel(draft: Draft, items: Catalog, model: string): Partial<Draft> {
  const policy = items.policies.find((item) => item.profile.profileKey === model)
  return {
    model,
    ratio: '',
    reference: false,
    videoSeconds: defaultVideoSeconds(policy),
    task: null,
  }
}

function selectedDuration(
  draft: Draft,
  policy: VideoModelPolicy,
  formValue: string | boolean | undefined,
): string {
  const field = durationField(policy)
  if (!field) return ''
  const saved = draft.videoSeconds === null ? '' : String(draft.videoSeconds)
  if (durationAllowed(field, saved)) return saved
  if (typeof formValue === 'string' && durationAllowed(field, formValue)) return formValue
  const fallback = defaultVideoSeconds(policy)
  return fallback === null ? (field.type === 'enum' ? (field.enum?.[0] ?? '') : '') : String(fallback)
}

function videoForm(policy: VideoModelPolicy, draft: Draft, prompt: string) {
  const form = initialVideoDraft(policy)
  form.parameterValues.prompt = prompt
  const key = policy.profile.parameters.duration ? 'duration' : 'durationSec'
  if (durationField(policy))
    form.parameterValues[key] = selectedDuration(draft, policy, form.parameterValues[key])
  // Hypit 没有分辨率选择器，优先使用档案默认值，否则按发布顺序取首项，由核价框确认。
  if (!form.parameterValues.resolution && policy.resolutions?.[0])
    form.parameterValues.resolution = policy.resolutions[0]
  if (draft.ratio) form.aspectRatio = draft.ratio
  return form
}

export function requestVideo(draft: Draft, items: Catalog) {
  const policy = items.policies.find((item) => item.profile.profileKey === draft.model)
  if (!policy || !draft.plan || !draft.source) throw new Error('请先选择视频模型和原片')
  const form = videoForm(policy, draft, draft.plan.prompt)
  if (draft.reference) {
    const source = draft.source
    if (!items.assets.some((asset) => asset.id === source.assetId && asset.versionId === source.versionId)) {
      throw new Error('原片版本已变更，请重新选择')
    }
    form.references = [{ id: 'source', role: 'video_reference', assetId: source.assetId }]
  }
  const result = validateVideoDraft(policy, form, items.assets, newVideoIdempotencyKey())
  if (!result.ok) throw new Error(result.errors.join('，'))
  const { modelId, configVersion } = policy.profile
  return { ...result.body, expectedModel: { modelId, configVersion } }
}

export function exportPlan(plan: Plan) {
  const blob = new Blob(
    [[plan.brief, plan.timeline, plan.transcript, plan.prompt].filter(Boolean).join('\n\n')],
    { type: 'text/plain;charset=utf-8' },
  )
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = '复刻方案.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
