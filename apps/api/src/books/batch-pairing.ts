export const BATCH_MAX_ITEMS = 30

export type PairingKind = 'audio' | 'script' | 'insert'

export type PairingFile = {
  id: string
  name: string
  byteSize?: number
}

export type PairingChoice = {
  audioId: string
  scriptId?: string | null
  insertId?: string | null
}

export type PairingInput = {
  audios: readonly PairingFile[]
  scripts?: readonly PairingFile[]
  inserts?: readonly PairingFile[]
  choices?: readonly PairingChoice[]
}

export type PairingSideStatus = 'matched' | 'ambiguous' | 'none'
export type PairingSideSource = 'auto' | 'explicit'

export type PairingSide = {
  status: PairingSideStatus
  source: PairingSideSource
  fileId: string | null
  fileName: string | null
  candidates: PairingFile[]
}

export type PairingRow = {
  audioId: string
  audioName: string
  script: PairingSide
  insert: PairingSide
}

export type PairingRejectionReason = 'duplicate' | 'limit' | 'empty' | 'unsupported-format' | 'too-large'

export type PairingRejection = {
  kind: PairingKind
  id: string
  name: string
  reason: PairingRejectionReason
}

export type PairingResult = {
  maxItems: number
  rows: PairingRow[]
  rejected: PairingRejection[]
  unused: { scripts: PairingFile[]; inserts: PairingFile[] }
  counts: {
    accepted: number
    rejected: number
    scriptsPaired: number
    insertsPaired: number
    maxItems: number
  }
}

type FileRule = {
  extension: RegExp
  limit: number
}

const FILE_RULES: Readonly<Record<PairingKind, FileRule>> = {
  audio: { extension: /\.(?:mp3|wav|m4a|aac|flac|ogg|opus)$/iu, limit: 3_000_000_000 },
  script: { extension: /\.(?:txt|docx|md)$/iu, limit: 12_000_000 },
  insert: { extension: /\.(?:jpe?g|png|webp)$/iu, limit: 20_000_000 },
}

export function stemOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

export function uniqueNumberOf(name: string): string | null {
  const groups = stemOf(name).match(/\d+/gu)
  if (groups === null || groups.length !== 1) return null
  return groups[0]!.replace(/^0+(?=\d)/u, '')
}

function fileProblem(kind: PairingKind, file: PairingFile): PairingRejectionReason | null {
  const rule = FILE_RULES[kind]
  if (!rule.extension.test(file.name)) return 'unsupported-format'
  if (file.byteSize === undefined) return null
  if (file.byteSize === 0) return 'empty'
  if (file.byteSize > rule.limit) return 'too-large'
  return null
}

function rejectOf(kind: PairingKind, file: PairingFile, reason: PairingRejectionReason): PairingRejection {
  return { kind, id: file.id, name: file.name, reason }
}

function admitAudios(input: PairingInput): {
  rows: { audioId: string; audioName: string }[]
  rejected: PairingRejection[]
} {
  const rows: { audioId: string; audioName: string }[] = []
  const rejected: PairingRejection[] = []
  const seen = new Set<string>()
  for (const file of input.audios) {
    const problem = fileProblem('audio', file)
    if (problem !== null) {
      rejected.push(rejectOf('audio', file, problem))
      continue
    }
    if (seen.has(file.id)) {
      rejected.push(rejectOf('audio', file, 'duplicate'))
      continue
    }
    if (rows.length >= BATCH_MAX_ITEMS) {
      rejected.push(rejectOf('audio', file, 'limit'))
      continue
    }
    seen.add(file.id)
    rows.push({ audioId: file.id, audioName: file.name })
  }
  return { rows, rejected }
}

function admitAttachments(
  kind: 'script' | 'insert',
  files: readonly PairingFile[],
  rejected: PairingRejection[],
): PairingFile[] {
  const byId = new Map<string, PairingFile>()
  for (const file of files) {
    const problem = fileProblem(kind, file)
    if (problem !== null) {
      rejected.push(rejectOf(kind, file, problem))
      continue
    }
    byId.set(file.id, {
      id: file.id,
      name: file.name,
      ...(file.byteSize === undefined ? {} : { byteSize: file.byteSize }),
    })
  }
  return [...byId.values()]
}

function emptySide(source: PairingSideSource, status: PairingSideStatus): PairingSide {
  return { status, source, fileId: null, fileName: null, candidates: [] }
}

function matchedSide(file: PairingFile, source: PairingSideSource): PairingSide {
  return {
    status: 'matched',
    source,
    fileId: file.id,
    fileName: file.name,
    candidates: [],
  }
}

type KeyFunction = (name: string) => string | null

const KEY_FUNCTIONS: readonly KeyFunction[] = [stemOf, uniqueNumberOf]

function autoSide(
  kind: 'script' | 'insert',
  audioName: string,
  files: readonly PairingFile[],
  rows: readonly { audioId: string; audioName: string }[],
): PairingSide {
  for (const keyOf of KEY_FUNCTIONS) {
    const value = keyOf(audioName)
    if (value === null || value.length === 0) continue
    const matches = files.filter((file) => keyOf(file.name) === value)
    if (matches.length === 0) continue
    const sharing = rows.filter((row) => keyOf(row.audioName) === value)
    if (matches.length !== 1 || sharing.length !== 1) {
      return {
        status: 'ambiguous',
        source: 'auto',
        fileId: null,
        fileName: null,
        candidates: matches.map((file) => ({ ...file })),
      }
    }
    return matchedSide(matches[0]!, 'auto')
  }
  return emptySide('auto', 'none')
}

function explicitSide(
  selection: string | null | undefined,
  files: readonly PairingFile[],
  used: Set<string>,
): PairingSide | null {
  if (selection === undefined) return null
  if (selection === null) return emptySide('explicit', 'none')
  const chosen = files.find((file) => file.id === selection)
  if (chosen === undefined) return emptySide('explicit', 'none')
  used.add(chosen.id)
  return matchedSide(chosen, 'explicit')
}

function choiceMapOf(choices: readonly PairingChoice[] | undefined): Map<string, PairingChoice> {
  const map = new Map<string, PairingChoice>()
  for (const choice of choices ?? []) map.set(choice.audioId, choice)
  return map
}

type SideResolutionInput = {
  kind: 'script' | 'insert'
  files: readonly PairingFile[]
  rows: readonly { audioId: string; audioName: string }[]
  choices: Map<string, PairingChoice>
  used: Set<string>
}

function sideFor(input: SideResolutionInput, row: { audioId: string; audioName: string }): PairingSide {
  const choice = input.choices.get(row.audioId)
  const selection = input.kind === 'script' ? choice?.scriptId : choice?.insertId
  const explicit = explicitSide(selection, input.files, input.used)
  if (explicit !== null) return explicit
  const resolved = autoSide(input.kind, row.audioName, input.files, input.rows)
  if (resolved.status === 'matched' && resolved.fileId !== null) input.used.add(resolved.fileId)
  return resolved
}

export function pairBatchFiles(input: PairingInput): PairingResult {
  const admitted = admitAudios(input)
  const rejected = [...admitted.rejected]
  const scripts = admitAttachments('script', input.scripts ?? [], rejected)
  const inserts = admitAttachments('insert', input.inserts ?? [], rejected)
  const choices = choiceMapOf(input.choices)
  const usedScripts = new Set<string>()
  const usedInserts = new Set<string>()
  const rows: PairingRow[] = admitted.rows.map((row) => ({
    audioId: row.audioId,
    audioName: row.audioName,
    script: sideFor({ kind: 'script', files: scripts, rows: admitted.rows, choices, used: usedScripts }, row),
    insert: sideFor({ kind: 'insert', files: inserts, rows: admitted.rows, choices, used: usedInserts }, row),
  }))
  return {
    maxItems: BATCH_MAX_ITEMS,
    rows,
    rejected,
    unused: {
      scripts: scripts.filter((file) => !usedScripts.has(file.id)),
      inserts: inserts.filter((file) => !usedInserts.has(file.id)),
    },
    counts: {
      accepted: rows.length,
      rejected: rejected.length,
      scriptsPaired: rows.filter((row) => row.script.status === 'matched').length,
      insertsPaired: rows.filter((row) => row.insert.status === 'matched').length,
      maxItems: BATCH_MAX_ITEMS,
    },
  }
}
