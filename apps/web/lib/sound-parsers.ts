import type {
  SoundComparison,
  SoundExportRecord,
  SoundRevisionDetail,
  SoundState,
  SoundVerification,
} from './sound-types.ts'

type RecordValue = Record<string, unknown>

function obj(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isProfile(value: unknown): boolean {
  return value === 'natural' || value === 'soft' || value === 'off'
}

function assertSnapshot(value: unknown, message: string): asserts value is RecordValue {
  const snapshot = obj(value)
  if (!snapshot || !Array.isArray(snapshot.actions) || !Array.isArray(snapshot.cues)) {
    throw new Error(message)
  }
  if (!obj(snapshot.music) || !obj(snapshot.timeline)) throw new Error(message)
  if (!isProfile(snapshot.profile) || !isNumber(snapshot.editorRevision)) throw new Error(message)
}

function assertSummary(value: unknown, message: string): void {
  const summary = obj(value)
  if (!summary || !isNumber(summary.revision) || !isProfile(summary.profile)) throw new Error(message)
  if (!isText(summary.description) || !Array.isArray(summary.mutedShots)) throw new Error(message)
}

function assertPlayback(value: unknown, message: string): void {
  const playback = obj(value)
  if (!playback || !isText(playback.url) || playback.url.length === 0) throw new Error(message)
  if (!isText(playback.expiresAt) || !isText(playback.versionId)) throw new Error(message)
}

function assertVerification(value: unknown, message: string): asserts value is RecordValue {
  const verification = obj(value)
  if (!verification || typeof verification.ok !== 'boolean') throw new Error(message)
  if (!Array.isArray(verification.failures) || !obj(verification.checks)) throw new Error(message)
}

function assertMix(value: unknown, message: string): void {
  const mix = obj(value)
  if (!mix || !isNumber(mix.voiceSamples) || !isNumber(mix.voiceToBedDb)) throw new Error(message)
  if (typeof mix.voicePreserved !== 'boolean' || !Array.isArray(mix.cues)) throw new Error(message)
  if (!Array.isArray(mix.shots) || !obj(mix.voice) || !obj(mix.music) || !obj(mix.foley)) {
    throw new Error(message)
  }
}

function assertOutput(value: unknown, message: string): void {
  const output = obj(value)
  if (!output || !obj(output.video) || !obj(output.audio) || !isNumber(output.durationSeconds)) {
    throw new Error(message)
  }
}

function assertExport(value: unknown, message: string): asserts value is SoundExportRecord {
  const exported = obj(value)
  if (!exported || !isText(exported.id) || !isNumber(exported.revision)) throw new Error(message)
  if (!isText(exported.outputSha256) || !isNumber(exported.outputBytes)) throw new Error(message)
  assertPlayback(exported.playback, message)
  const result = obj(exported.result)
  if (!result || !isProfile(result.profile) || !obj(result.frames)) throw new Error(message)
  assertMix(result.mix, message)
  assertOutput(result.output, message)
  assertVerification(result.verification, message)
}

function parseExportList(value: unknown, message: string): SoundExportRecord[] {
  if (!Array.isArray(value)) throw new Error(message)
  for (const entry of value) assertExport(entry, message)
  return value as SoundExportRecord[]
}

function assertDetail(value: unknown, message: string): asserts value is SoundRevisionDetail {
  const detail = obj(value)
  if (!detail || !isText(detail.id) || !isNumber(detail.revision)) throw new Error(message)
  assertSummary(detail.summary, message)
  assertSnapshot(detail.snapshot, message)
  parseExportList(detail.exports, message)
}

function stateRecordOf(value: unknown, message: string): RecordValue {
  const raw = obj(value)
  if (!raw || typeof raw.initialized !== 'boolean' || !isText(raw.exporter)) throw new Error(message)
  if (raw.currentRevision !== null && !isNumber(raw.currentRevision)) throw new Error(message)
  const editor = obj(raw.editor)
  if (!editor || typeof editor.initialized !== 'boolean') throw new Error(message)
  return raw
}

function assertStateLists(raw: RecordValue, message: string): void {
  if (!Array.isArray(raw.revisions)) throw new Error(message)
  for (const entry of raw.revisions) assertSummary(entry, message)
  if (raw.active !== null && raw.active !== undefined) assertDetail(raw.active, message)
  if (raw.plan !== null && raw.plan !== undefined) assertSnapshot(raw.plan, message)
  parseExportList(raw.exports, message)
}

export function parseSoundState(payload: Record<string, unknown>): SoundState {
  const message = '动作音效状态响应异常'
  if (payload.status !== 'ok') throw new Error(message)
  const raw = stateRecordOf(payload.sound, message)
  assertStateLists(raw, message)
  return raw as unknown as SoundState
}

export function parseSoundExportPayload(payload: Record<string, unknown>): SoundExportRecord {
  const message = '混音导出响应异常'
  if (payload.status !== 'ok') throw new Error(message)
  assertExport(payload.soundExport, message)
  return payload.soundExport
}

export function parseSoundVerificationPayload(payload: Record<string, unknown>): SoundVerification {
  const message = '混音复核响应异常'
  if (payload.status !== 'ok') throw new Error(message)
  assertVerification(payload.verification, message)
  return payload.verification as unknown as SoundVerification
}

function comparisonRecord(value: unknown): RecordValue {
  const comparison = obj(value)
  if (!comparison || typeof comparison.ok !== 'boolean') throw new Error('混音对比响应异常')
  for (const key of ['videoFramesEqual', 'timestampsEqual', 'pixelsEqual', 'identical', 'diffLocalized']) {
    if (typeof comparison[key] !== 'boolean') throw new Error('混音对比响应异常')
  }
  if (!isNumber(comparison.leftRevision) || !isNumber(comparison.rightRevision)) {
    throw new Error('混音对比响应异常')
  }
  if (!Array.isArray(comparison.shots) || !Array.isArray(comparison.changedShots)) {
    throw new Error('混音对比响应异常')
  }
  if (!obj(comparison.checks)) throw new Error('混音对比响应异常')
  return comparison
}

export function parseSoundComparisonPayload(payload: Record<string, unknown>): SoundComparison {
  if (payload.status !== 'ok') throw new Error('混音对比响应异常')
  return comparisonRecord(payload.comparison) as unknown as SoundComparison
}
