import { digestOf } from './canonical.ts'
import { ScriptVideoError } from './errors.ts'
import { findScriptVideoExample } from './examples.ts'
import { buildScriptGraph } from './graph.ts'
import { applyRowSettings, parseScriptText, scriptsTextOfRows } from './parser.ts'
import { assertValidSeconds, type CreateCopyInput, type PatchCopyInput, type PreviewInput } from './policy.ts'
import { normalizeScriptSettings } from './settings.ts'
import { assertTaskModels } from './tasks.service.ts'
import type { ScriptGraph, ScriptRow, ScriptSnapshot } from './types.ts'

export const SCRIPT_SNAPSHOT_FORMAT = 'optisensus.script-video@1' as const

function exampleScripts(exampleId: string | undefined): string | undefined {
  if (exampleId === undefined) return undefined
  const example = findScriptVideoExample(exampleId)
  if (!example) throw new ScriptVideoError('SCRIPT_VIDEO_EXAMPLE_NOT_FOUND', '示例不存在或不可用')
  return example.scriptsText
}

function requireRows(rows: readonly ScriptRow[]): void {
  if (rows.length === 0) throw new ScriptVideoError('SCRIPT_VIDEO_ROWS_EMPTY', '请先填写至少一条文案')
  assertValidSeconds(rows.map((row) => row.seconds))
}

function newRows(scriptsText: string, rowSettings: CreateCopyInput['rowSettings']): ScriptRow[] {
  return applyRowSettings(parseScriptText(scriptsText), rowSettings)
}

function updatedRows(current: ScriptSnapshot, input: PatchCopyInput): ScriptRow[] {
  if (input.scriptsText !== undefined) return newRows(input.scriptsText, input.rowSettings)
  if (input.rowSettings !== undefined) return applyRowSettings(current.rows, input.rowSettings)
  return [...current.rows]
}

export type PreparedSnapshot = { snapshot: ScriptSnapshot; snapshotDigest: string }

export function prepareNewSnapshot(input: CreateCopyInput): PreparedSnapshot {
  const scriptsText = input.scriptsText ?? exampleScripts(input.sourceExampleId)
  if (scriptsText === undefined) {
    throw new ScriptVideoError('SCRIPT_VIDEO_INVALID_INPUT', '请求参数不合法')
  }
  const rows = newRows(scriptsText, input.rowSettings)
  requireRows(rows)
  const settings = normalizeScriptSettings(input.settings ?? {})
  assertTaskModels(settings)
  const snapshot: ScriptSnapshot = {
    format: SCRIPT_SNAPSHOT_FORMAT,
    name: input.name,
    sourceExampleId: input.sourceExampleId ?? null,
    rows,
    settings,
  }
  return { snapshot, snapshotDigest: digestOf(snapshot) }
}

export function prepareUpdatedSnapshot(current: ScriptSnapshot, input: PatchCopyInput): PreparedSnapshot {
  const rows = updatedRows(current, input)
  requireRows(rows)
  const settings = normalizeScriptSettings({
    ...current.settings,
    ...(input.settings === undefined ? {} : input.settings),
  })
  assertTaskModels(settings)
  const snapshot: ScriptSnapshot = {
    format: SCRIPT_SNAPSHOT_FORMAT,
    name: input.name ?? current.name,
    sourceExampleId: current.sourceExampleId,
    rows,
    settings,
  }
  return { snapshot, snapshotDigest: digestOf(snapshot) }
}

export function previewOf(input: PreviewInput): { graph: ScriptGraph; scriptsText: string } {
  const rows = newRows(input.scriptsText, input.rowSettings)
  const settings = normalizeScriptSettings(input.settings ?? {})
  return {
    graph: buildScriptGraph({ rows, settings }),
    scriptsText: scriptsTextOfRows(rows),
  }
}
