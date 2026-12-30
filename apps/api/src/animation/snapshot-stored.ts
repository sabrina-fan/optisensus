import { requiredField, snapshotInvalid } from './snapshot-core.ts'
import { exactRecord, identifierOf, integerOf, nonEmptyText, recordOf, sha256Of } from './values.ts'

export type RawSnapshot = {
  look?: unknown
  recipe: { id: string; version: number }
  engine: string
  renderTemplate: { id: string; version: number }
  effect: string
  title: string
  font: { family: string }
  audio: { mode: string }
  input: { path: string; kind: string; asset: Record<string, unknown> }
  timeline: { width: number; height: number; fps: number; frames: number; durationSeconds: number }
  timeoutMs: number
  template: {
    templateId: string
    version: number
    name: string
    kind: string
    snapshotHash: string
    snapshot: unknown
  }
}

function rawRecipe(record: Record<string, unknown>): RawSnapshot['recipe'] {
  const recipe = exactRecord(record.recipe, ['id', 'version'])
  const id = requiredField(identifierOf(recipe?.id))
  const version = requiredField(integerOf(recipe?.version, 1, 1000))
  return { id, version }
}

function rawAsset(record: Record<string, unknown>): RawSnapshot['input'] {
  const input = exactRecord(record.input, ['path', 'kind', 'asset'])
  const asset = requiredField(recordOf(input?.asset))
  const path = requiredField(nonEmptyText(input?.path, 128))
  if (input?.kind !== 'image') snapshotInvalid()
  return { path, kind: 'image', asset }
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function rawTimeline(record: Record<string, unknown>): RawSnapshot['timeline'] {
  const timeline = requiredField(recordOf(record.timeline))
  return {
    width: requiredField(integerOf(timeline.width, 1, Number.MAX_SAFE_INTEGER)),
    height: requiredField(integerOf(timeline.height, 1, Number.MAX_SAFE_INTEGER)),
    fps: requiredField(integerOf(timeline.fps, 1, Number.MAX_SAFE_INTEGER)),
    frames: requiredField(integerOf(timeline.frames, 1, Number.MAX_SAFE_INTEGER)),
    durationSeconds: requiredField(finiteNumber(timeline.durationSeconds)),
  }
}

function rawTemplate(record: Record<string, unknown>): RawSnapshot['template'] {
  const template = requiredField(
    exactRecord(record.template, ['templateId', 'version', 'name', 'kind', 'snapshotHash', 'snapshot']),
  )
  const templateId = requiredField(identifierOf(template.templateId))
  const version = requiredField(integerOf(template.version, 1, Number.MAX_SAFE_INTEGER))
  const name = requiredField(nonEmptyText(template.name, 200))
  const snapshotHash = requiredField(sha256Of(template.snapshotHash))
  if (template.kind !== 'editing-style') snapshotInvalid()
  return {
    templateId,
    version,
    name,
    kind: 'editing-style',
    snapshotHash,
    snapshot: template.snapshot,
  }
}

const STORED_KEYS = [
  'formatVersion',
  'recipe',
  'engine',
  'renderTemplate',
  'effect',
  'title',
  'font',
  'audio',
  'input',
  'timeline',
  'timeoutMs',
  'template',
] as const

export function parseStoredShape(value: unknown): RawSnapshot {
  const root = exactRecord(value, STORED_KEYS) ?? exactRecord(value, [...STORED_KEYS, 'look'])
  if (!root || root.formatVersion !== 1) snapshotInvalid()
  const renderTemplate = exactRecord(root.renderTemplate, ['id', 'version'])
  const font = exactRecord(root.font, ['family'])
  const audio = exactRecord(root.audio, ['mode'])
  const templateId = requiredField(identifierOf(renderTemplate?.id))
  const templateVersion = requiredField(integerOf(renderTemplate?.version, 1, 1000))
  return {
    recipe: rawRecipe(root),
    look: root.look,
    engine: requiredField(nonEmptyText(root.engine, 64)),
    renderTemplate: { id: templateId, version: templateVersion },
    effect: requiredField(nonEmptyText(root.effect, 64)),
    title: requiredField(nonEmptyText(root.title, 200)),
    font: { family: requiredField(nonEmptyText(font?.family, 80)) },
    audio: { mode: requiredField(nonEmptyText(audio?.mode, 32)) },
    input: rawAsset(root),
    timeline: rawTimeline(root),
    timeoutMs: requiredField(integerOf(root.timeoutMs, 1, 120_000)),
    template: rawTemplate(root),
  }
}
