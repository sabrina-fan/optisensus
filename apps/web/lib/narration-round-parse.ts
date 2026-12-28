import { taskMoney } from './jm-cny.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  isNonEmptyText,
  isNonNegativeInt,
  isNonNegativeNumber,
  isPositiveInt,
  isText,
} from './narration-parse-primitives.ts'
import { parseTask } from './narration-parse.ts'
import type {
  JmEditScript,
  JmRestartResult,
  JmRoundDownload,
  JmRoundDownloadKind,
  JmRoundHistory,
  JmRoundOutput,
  JmRoundRecord,
  JmRoundsView,
  JmRoundSegment,
  JmSaveTemplateResult,
} from './narration-round-types.ts'

const EDIT_SCRIPT_SCHEMA = 'jm.edit-script.export.v1'

function parseDownloadKind(value: unknown): JmRoundDownloadKind | undefined {
  return value === 'full_video' || value === 'record' || value === 'segment' ? value : undefined
}

function optionalDownloadFileName(raw: unknown): string | undefined | null {
  if (raw === undefined) return undefined
  return isNonEmptyText(raw, 255) ? raw : null
}

function optionalSegmentIndex(raw: unknown): number | undefined | null {
  if (raw === undefined) return undefined
  return isPositiveInt(raw) ? raw : null
}

function parseDownload(value: unknown): JmRoundDownload | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const kind = parseDownloadKind(record.kind)
  if (!kind || !isNonEmptyText(record.label, 80)) return undefined
  const fileName = optionalDownloadFileName(record.file_name)
  const segmentIndex = optionalSegmentIndex(record.segment_index)
  if (fileName === null || segmentIndex === null) return undefined
  const download: JmRoundDownload = { kind, label: record.label }
  if (fileName !== undefined) download.fileName = fileName
  if (segmentIndex !== undefined) download.segmentIndex = segmentIndex
  return download
}

function parseSegment(value: unknown): JmRoundSegment | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (
    !isPositiveInt(record.index) ||
    !isText(record.text, 200_000) ||
    !isNonNegativeNumber(record.duration) ||
    !isNonEmptyText(record.status, 64) ||
    !isNonNegativeNumber(record.cost)
  ) {
    return undefined
  }
  if (record.file !== null && !isNonEmptyText(record.file, 255)) return undefined
  return {
    index: record.index,
    text: record.text,
    duration: record.duration,
    status: record.status,
    cost: record.cost,
    file: record.file as string | null,
  }
}

function parseOutput(value: unknown): JmRoundOutput | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const nullableString = (raw: unknown, max: number): string | null | undefined =>
    raw === null ? null : isNonEmptyText(raw, max) ? raw : undefined
  const nullableNumber = (raw: unknown, positive: boolean): number | null | undefined =>
    raw === null
      ? null
      : positive
        ? isPositiveInt(raw)
          ? raw
          : undefined
        : isNonNegativeInt(raw)
          ? raw
          : undefined
  const compositionId = nullableString(record.composition_id, 128)
  const versionNumber = nullableNumber(record.version_number, true)
  const contentType = nullableString(record.content_type, 128)
  const byteSize = nullableNumber(record.byte_size, false)
  const sha256 = nullableString(record.sha256, 128)
  const createdAt = nullableString(record.created_at, 64)
  if (
    compositionId === undefined ||
    versionNumber === undefined ||
    !isNonEmptyText(record.file_name, 255) ||
    contentType === undefined ||
    byteSize === undefined ||
    sha256 === undefined ||
    createdAt === undefined
  ) {
    return undefined
  }
  return {
    compositionId,
    versionNumber,
    fileName: record.file_name,
    contentType,
    byteSize,
    sha256,
    createdAt,
  }
}

function parseList<T>(raw: unknown, parse: (value: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const result: T[] = []
  for (const item of raw) {
    const parsed = parse(item)
    if (!parsed) return undefined
    result.push(parsed)
  }
  return result
}

function hasRoundIdentity(record: JsonRecord): boolean {
  const fields = [
    [record.round_key, 128],
    [record.name, 80],
    [record.status, 64],
    [record.archived_at, 64],
  ] as const
  return fields.every(([value, max]) => isNonEmptyText(value, max))
}

function hasRoundNumbers(record: JsonRecord): boolean {
  return (
    isPositiveInt(record.round_number) &&
    isNonNegativeNumber(record.budget) &&
    isNonNegativeNumber(record.spent) &&
    typeof record.authorized === 'boolean'
  )
}

function parseRoundHistory(value: unknown): JmRoundHistory | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (!hasRoundIdentity(record) || !hasRoundNumbers(record)) return undefined
  const output = parseOutput(record.output)
  const segments = parseList(record.segments, parseSegment)
  const downloads = parseList(record.downloads, parseDownload)
  if (output === undefined || !segments || !downloads) return undefined
  return {
    roundNumber: record.round_number as number,
    roundKey: record.round_key as string,
    name: record.name as string,
    status: record.status as string,
    archivedAt: record.archived_at as string,
    ...taskMoney(record),
    budget: record.budget as number,
    spent: record.spent as number,
    authorized: record.authorized as boolean,
    output,
    segments,
    downloads,
  }
}

function parseRoundHistoryList(value: unknown): JmRoundHistory[] | undefined {
  if (!Array.isArray(value)) return undefined
  const rounds: JmRoundHistory[] = []
  for (const item of value) {
    const round = parseRoundHistory(item)
    if (!round) return undefined
    rounds.push(round)
  }
  return rounds
}

export function parseRoundsEnvelope(payload: unknown): JmRoundsView | undefined {
  const body = asRecord(payload)
  if (
    !body ||
    body.status !== 'ok' ||
    !isNonEmptyText(body.task_id, 128) ||
    !isPositiveInt(body.round_number) ||
    !isNonEmptyText(body.round_key, 128)
  ) {
    return undefined
  }
  const rounds = parseRoundHistoryList(body.rounds)
  if (!rounds) return undefined
  return {
    taskId: body.task_id,
    roundNumber: body.round_number,
    roundKey: body.round_key,
    rounds,
  }
}

export function parseRestartEnvelope(payload: unknown): JmRestartResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || typeof body.unchanged !== 'boolean') return undefined
  const task = parseTask(body.task)
  const rounds = parseRoundHistoryList(body.rounds)
  if (!task || !rounds) return undefined
  return { unchanged: body.unchanged, task, rounds }
}

export function parseRoundRecordEnvelope(payload: unknown): JmRoundRecord | undefined {
  const body = asRecord(payload)
  if (
    !body ||
    body.status !== 'ok' ||
    !isNonEmptyText(body.schema_version, 128) ||
    !isNonEmptyText(body.file_name, 255)
  ) {
    return undefined
  }
  const record = asRecord(body.record)
  if (!record) return undefined
  return { schemaVersion: body.schema_version, fileName: body.file_name, record }
}

function isExportEnvelope(value: JsonRecord): boolean {
  return (
    value.schema_version === EDIT_SCRIPT_SCHEMA &&
    isNonEmptyText(value.file_name, 255) &&
    asRecord(value.export) !== undefined
  )
}

function hasExportHeader(record: JsonRecord): boolean {
  return (
    isNonEmptyText(record.task_id, 128) &&
    isPositiveInt(record.task_version) &&
    Array.isArray(record.planned_segments) &&
    Array.isArray(record.history) &&
    record.schema_version === EDIT_SCRIPT_SCHEMA
  )
}

function parseExportRound(value: unknown): JmEditScript['export']['round'] | undefined {
  const round = asRecord(value)
  if (!round || !isPositiveInt(round.number) || !isNonEmptyText(round.key, 128)) return undefined
  return { number: round.number, key: round.key }
}

function exportRecordOf(body: JsonRecord): JmEditScript['export'] | undefined {
  const exportRecord = asRecord(body.export)
  if (!exportRecord || !hasExportHeader(exportRecord)) return undefined
  const round = parseExportRound(exportRecord.round)
  if (!round) return undefined
  return { ...exportRecord, round } as JmEditScript['export']
}

export function parseEditScriptEnvelope(payload: unknown): JmEditScript | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !isExportEnvelope(body)) return undefined
  const exportRecord = exportRecordOf(body)
  if (!exportRecord) return undefined
  return {
    schemaVersion: body.schema_version as string,
    fileName: body.file_name as string,
    export: exportRecord,
  }
}

export function parseSaveTemplateEnvelope(payload: unknown): JmSaveTemplateResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const task = parseTask(body.task)
  const library = asRecord(body.library)
  if (!task || !library || !isNonEmptyText(library.id, 128) || !isNonEmptyText(library.name, 200)) {
    return undefined
  }
  return { library: { id: library.id, name: library.name }, task }
}
