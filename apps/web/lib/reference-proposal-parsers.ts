import type {
  ReferenceAnalysis,
  ReferenceAnalysisSummary,
  ReferenceFrame,
  ReferenceInterval,
  ReferenceLayoutOption,
  ReferenceOverview,
  ReferencePlayback,
  ReferenceProposal,
  ReferenceProposalCitation,
  ReferenceProposalContent,
  ReferenceProposalHistoryEntry,
  ReferenceProposalInvocation,
  ReferenceProposalSource,
  ReferenceSourceSnapshot,
  ReferenceState,
} from './reference-proposal-types.ts'

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function nullableStr(value: unknown): string | null | undefined {
  return value === null ? null : str(value)
}

function strList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return undefined
  return value as string[]
}

function pickStrings<K extends string>(value: Rec, keys: readonly K[]): Record<K, string> | undefined {
  const result = {} as Record<K, string>
  for (const key of keys) {
    const parsed = str(value[key])
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

function pickNullableStrings<K extends string>(
  value: Rec,
  keys: readonly K[],
): Record<K, string | null> | undefined {
  const result = {} as Record<K, string | null>
  for (const key of keys) {
    const parsed = nullableStr(value[key])
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

function parseArray<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: T[] = []
  for (const entry of value) {
    const parsed = parse(entry)
    if (parsed === undefined) return undefined
    items.push(parsed)
  }
  return items
}

type PlaybackField = { playback?: ReferencePlayback }

function parsePlayback(value: unknown): PlaybackField | undefined {
  if (value === undefined) return {}
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['url', 'method', 'purpose', 'versionId', 'expiresAt'])
  if (!strings) return undefined
  return { playback: { ...strings } }
}

function parseFrameOutput(value: unknown): ReferenceFrame['output'] | undefined {
  if (!isRecord(value)) return undefined
  const sha256 = str(value.sha256)
  const byteSize = num(value.byteSize)
  const contentType = str(value.contentType)
  const width = num(value.width)
  const height = num(value.height)
  if (!sha256 || byteSize === undefined || !contentType || width === undefined || height === undefined) {
    return undefined
  }
  return { sha256, byteSize, contentType, width, height }
}

type FrameCore = Pick<
  ReferenceFrame,
  'index' | 'fraction' | 'requestedSeconds' | 'pointSeconds' | 'actualSeconds' | 'versionId' | 'fileName'
>

function parseFrameCore(value: Rec): FrameCore | undefined {
  const index = num(value.index)
  const fraction = num(value.fraction)
  const strings = pickStrings(value, [
    'requestedSeconds',
    'pointSeconds',
    'actualSeconds',
    'versionId',
    'fileName',
  ])
  if (index === undefined || fraction === undefined || !strings) return undefined
  return { index, fraction, ...strings }
}

function parseReferenceFrame(value: unknown): ReferenceFrame | undefined {
  if (!isRecord(value)) return undefined
  const physical = parseReferenceFrameParts(value)
  if (!physical) return undefined
  return { ...physical.core, output: physical.output, ...physical.playback }
}

function parseReferenceFrameParts(
  value: Rec,
): { core: FrameCore; output: ReferenceFrame['output']; playback: PlaybackField } | undefined {
  const core = parseFrameCore(value)
  const output = parseFrameOutput(value.output)
  const playback = parsePlayback(value.playback)
  if (!core || !output || !playback) return undefined
  return { core, output, playback }
}

function parseSourceSnapshot(value: unknown): ReferenceSourceSnapshot | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, [
    'assetId',
    'versionId',
    'objectVersion',
    'sha256',
    'contentType',
    'fileName',
    'name',
    'durationSeconds',
  ])
  const byteSize = num(value.byteSize)
  if (!strings || byteSize === undefined) return undefined
  return { ...strings, byteSize }
}

function parseInterval(value: unknown): ReferenceInterval | undefined {
  if (!isRecord(value)) return undefined
  const startSeconds = num(value.startSeconds)
  const endSeconds = num(value.endSeconds)
  if (startSeconds === undefined || endSeconds === undefined) return undefined
  return { startSeconds, endSeconds }
}

export function parseReferenceStudy(state: Pick<ReferenceState, 'kind' | 'detail'>) {
  if (state.kind !== 'reference') return undefined
  const { analysisId, source } = state.detail
  const interval = parseInterval(state.detail.interval)
  if (!isRecord(source) || !interval || !str(analysisId)) return undefined
  const assetId = str(source.assetId)
  const versionId = str(source.versionId)
  if (!assetId || !versionId || interval.startSeconds < 0 || interval.endSeconds <= interval.startSeconds)
    return undefined
  return { assetId, versionId, ...interval }
}

function parseAnalysisSummary(value: unknown): ReferenceAnalysisSummary | undefined {
  if (!isRecord(value)) return undefined
  const analysisId = str(value.analysisId)
  const source = parseSourceSnapshot(value.source)
  const interval = parseInterval(value.interval)
  const frameCount = num(value.frameCount)
  const matchesCurrentSource = bool(value.matchesCurrentSource)
  if (!analysisId || !source || !interval || frameCount === undefined || matchesCurrentSource === undefined) {
    return undefined
  }
  const createdByUserId = str(value.createdByUserId)
  const createdAt = str(value.createdAt)
  return {
    analysisId,
    source,
    interval,
    frameCount,
    matchesCurrentSource,
    ...(createdByUserId ? { createdByUserId } : {}),
    ...(createdAt ? { createdAt } : {}),
  }
}

function parseReferenceAnalysis(value: unknown): ReferenceAnalysis | undefined {
  const summary = parseAnalysisSummary(value)
  if (!summary || !isRecord(value)) return undefined
  const frames = parseArray(value.frames, parseReferenceFrame)
  if (!frames) return undefined
  return {
    ...summary,
    frames,
    ...(isRecord(value.probe) ? { probe: value.probe } : {}),
  }
}

function parseLayoutOption(value: unknown): ReferenceLayoutOption | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['key', 'name', 'family', 'description', 'typography'])
  const palette = strList(value.palette)
  const motionNotes = strList(value.motionNotes)
  if (!strings || !palette || !motionNotes) return undefined
  return { ...strings, palette, motionNotes }
}

function parseCitation(value: unknown): ReferenceProposalCitation | undefined {
  if (!isRecord(value)) return undefined
  const frameIndex = num(value.frameIndex)
  const note = str(value.note)
  if (frameIndex === undefined || !note) return undefined
  return { frameIndex, note }
}

function parseProposalContent(value: unknown): ReferenceProposalContent | undefined {
  if (!isRecord(value)) return undefined
  const strings = pickStrings(value, ['title', 'summary', 'layoutKey', 'typography'])
  const palette = strList(value.palette)
  const motionNotes = strList(value.motionNotes)
  const citations = parseArray(value.citations, parseCitation)
  if (!strings || !palette || !motionNotes || !citations) return undefined
  const { frame } = value
  if (frame === undefined) return { ...strings, palette, motionNotes, citations }
  if (typeof frame !== 'number' || !Number.isSafeInteger(frame) || frame < 0) return undefined
  return { ...strings, palette, motionNotes, citations, frame }
}

function parseHistoryEntry(value: unknown): ReferenceProposalHistoryEntry | undefined {
  if (!isRecord(value)) return undefined
  const revision = num(value.revision)
  const content = parseProposalContent(value.content)
  const strings = pickStrings(value, ['editedByUserId', 'editedAt'])
  if (revision === undefined || !content || !strings) return undefined
  return { revision, content, ...strings }
}

function parseProposalSource(value: unknown): ReferenceProposalSource | undefined {
  if (!isRecord(value)) return undefined
  if (value.kind === 'no-reference') return { kind: 'no-reference' }
  if (value.kind !== 'reference') return undefined
  const analysisId = str(value.analysisId)
  const source = parseSourceSnapshot(value.source)
  const interval = parseInterval(value.interval)
  const frames = parseArray(value.frames, parseReferenceFrame)
  if (!analysisId || !source || !interval || !frames) return undefined
  return { kind: 'reference', analysisId, source, interval, frames }
}

function pickNullableDefaults<K extends string>(
  value: Rec,
  keys: readonly K[],
): Record<K, string | null> | undefined {
  const result = {} as Record<K, string | null>
  for (const key of keys) {
    const raw = value[key]
    const parsed = raw === undefined || raw === null ? null : str(raw)
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

function optionalNumber(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null
  return num(value)
}

function stringWithDefault(value: unknown, fallback: string): string | undefined {
  if (value === undefined) return fallback
  return str(value)
}

function parseParameters(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return {}
  return isRecord(value) ? value : undefined
}

function parseReplayed(value: unknown): boolean | undefined {
  if (value === undefined) return false
  return bool(value)
}

function parseInvocation(value: unknown): ReferenceProposalInvocation | undefined {
  if (!isRecord(value)) return undefined
  const status = str(value.status)
  if (!status) return undefined
  const purpose = stringWithDefault(value.purpose, 'not_invoked')
  if (purpose === undefined) return undefined
  const profileKey = stringWithDefault(value.profileKey, '')
  if (profileKey === undefined) return undefined
  const parameters = parseParameters(value.parameters)
  if (!parameters) return undefined
  const replayed = parseReplayed(value.replayed)
  if (replayed === undefined) return undefined
  const optional = pickNullableDefaults(value, [
    'invocationId',
    'provider',
    'modelId',
    'inputDigest',
    'providerRequestId',
  ])
  if (!optional) return undefined
  const times = pickNullableDefaults(value, ['createdAt', 'updatedAt', 'completedAt'])
  if (!times) return undefined
  const configVersion = optionalNumber(value.configVersion)
  if (configVersion === undefined) return undefined
  return {
    status,
    purpose,
    profileKey,
    ...optional,
    ...times,
    parameters,
    replayed,
    configVersion,
    usage: value.usage,
    error: value.error,
  }
}

type ProposalCore = Pick<
  ReferenceProposal,
  | 'proposalId'
  | 'kind'
  | 'requestKey'
  | 'revision'
  | 'matchesCurrentSource'
  | 'isActive'
  | 'createdAt'
  | 'updatedAt'
>

function proposalKind(value: unknown): ReferenceProposal['kind'] | undefined {
  if (value === 'reference' || value === 'layouts') return value
  return undefined
}

function parseProposalCore(value: Rec): ProposalCore | undefined {
  const strings = pickStrings(value, ['proposalId', 'requestKey', 'createdAt', 'updatedAt'])
  const kind = proposalKind(value.kind)
  const revision = num(value.revision)
  const matchesCurrentSource = bool(value.matchesCurrentSource)
  const isActive = bool(value.isActive)
  if (
    !strings ||
    !kind ||
    revision === undefined ||
    matchesCurrentSource === undefined ||
    isActive === undefined
  ) {
    return undefined
  }
  return { ...strings, kind, revision, matchesCurrentSource, isActive }
}

function parseReferenceProposal(value: unknown): ReferenceProposal | undefined {
  if (!isRecord(value)) return undefined
  const core = parseProposalCore(value)
  const ids = pickNullableStrings(value, ['analysisId', 'profileKey', 'editedByUserId', 'createdByUserId'])
  const source = parseProposalSource(value.source)
  const invocation = parseInvocation(value.invocation)
  const content = parseProposalContent(value.content)
  const original = parseProposalContent(value.originalContent)
  const history = parseArray(value.history, parseHistoryEntry)
  if (!core || !ids || !source || !invocation || !content || !original || !history) {
    return undefined
  }
  return { ...core, ...ids, source, invocation, content, originalContent: original, history }
}

function parseState(value: unknown): ReferenceState | undefined {
  if (!isRecord(value)) return undefined
  const kind = proposalStateKind(value.kind)
  const bindingKey = str(value.bindingKey)
  const activeProposalId = pickNullableStrings(value, ['activeProposalId'])
  const detail = isRecord(value.detail) ? value.detail : undefined
  if (!kind || !bindingKey || !activeProposalId || !detail) return undefined
  return { kind, bindingKey, ...activeProposalId, detail }
}

function proposalStateKind(value: unknown): ReferenceState['kind'] | undefined {
  if (value === 'reference' || value === 'no-reference') return value
  return undefined
}

function parseReferenceOverview(value: unknown): ReferenceOverview | undefined {
  if (!isRecord(value)) return undefined
  const state = parseState(value.state)
  const layouts = parseArray(value.layouts, parseLayoutOption)
  const analyses = parseArray(value.analyses, parseAnalysisSummary)
  const proposals = parseArray(value.proposals, parseReferenceProposal)
  if (!state || !layouts || !analyses || !proposals) return undefined
  return { state, layouts, analyses, proposals }
}

export function parseReferenceOverviewEnvelope(payload: unknown): ReferenceOverview | undefined {
  return isRecord(payload) ? parseReferenceOverview(payload.overview) : undefined
}

export function parseReferenceAnalysisEnvelope(payload: unknown): ReferenceAnalysis | undefined {
  return isRecord(payload) ? parseReferenceAnalysis(payload.analysis) : undefined
}

export function parseReferenceProposalEnvelope(payload: unknown): ReferenceProposal | undefined {
  return isRecord(payload) ? parseReferenceProposal(payload.proposal) : undefined
}
