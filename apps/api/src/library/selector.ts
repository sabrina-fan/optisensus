import { createHash } from 'node:crypto'
import type { LibraryCandidate, LibrarySelectionScene, LibraryShotRecord, SelectionInput } from './types.ts'
import { choicesFor } from './selector-rules.ts'

const MAX_CLIP_SECONDS = 15
const OPENING_SECONDS = 5
const FIRST_HISTORY_AGE = 5
const RECENT_HISTORY_LIMIT = 16
const SLOT_OFFSET = 0.05
const JITTER_SECONDS = 0.24
const BUSY_PENALTY = 12
const BATCH_PENALTY = 7
const TAG_COUNT_PENALTY = 0.45
const MATCH_WORDS =
  /下班|年底|步骤|选品|工具|封面|厚度|目录|书名|橱窗|开通|翻页|讲解|图解|配图|示例|全彩|AI|第一句|商品|操作|猫|狗/gu
const STRICT_TAGS = new Set(['scratch', 'dog', 'cat'])
const NO_JITTER_TAGS = new Set(['walk', 'buckle'])
const PRODUCT_CHOICES = ['catfood', 'dogfood', 'bed', 'cool', 'scratch', 'play', 'drink']
const EXACT_CHOICES = ['walk', 'buckle', 'packing', 'conveyor', 'bookface', 'booktitle']

type MutableState = {
  recent: Map<string, number>
  first: Map<string, number>
  openers: Map<string, number>
  busy: Map<string, number>
  usedBatch: Map<string, number>
  counts: Map<string, number>
  seen: Set<string>
  usedTakes: Set<string>
  lastTags: Map<string, number>
}

type SceneContext = {
  fps: number
  rng: () => number
  itemsEmpty: boolean
  claim: (key: string) => boolean
}

type ChosenTag = { tag: string; index: number }

function bump(map: Map<string, number>, key: string, amount = 1): void {
  map.set(key, (map.get(key) ?? 0) + amount)
}

function get(map: Map<string, number>, key: string): number {
  return map.get(key) ?? 0
}

function emptyState(): MutableState {
  return {
    recent: new Map(),
    first: new Map(),
    openers: new Map(),
    busy: new Map(),
    usedBatch: new Map(),
    counts: new Map(),
    seen: new Set(),
    usedTakes: new Set(),
    lastTags: new Map(),
  }
}

function markHistoryEntry(
  state: MutableState,
  entry: SelectionInput['history'][number],
  age: number,
  batchId: string,
): void {
  const sameBatch = batchId.length > 0 && entry.batchId === batchId
  if (sameBatch) for (const key of entry.keys) bump(state.usedBatch, key)
  if (entry.keys.length === 0) return
  if (!sameBatch && age >= FIRST_HISTORY_AGE) return
  bump(state.first, entry.keys[0]!)
  for (const key of entry.intro) bump(state.openers, key)
}

function markRecent(state: MutableState, keys: readonly string[], age: number): void {
  if (age >= RECENT_HISTORY_LIMIT) return
  for (const key of keys) if (!state.recent.has(key)) state.recent.set(key, age)
}

function updateHistoryState(state: MutableState, input: SelectionInput): void {
  let age = 0
  for (const entry of input.history) {
    if (entry.jobId === input.jobId) continue
    markHistoryEntry(state, entry, age, input.batchId)
    markRecent(state, entry.keys, age)
    age += 1
  }
}

function updatePendingState(state: MutableState, input: SelectionInput): void {
  for (const entry of input.pending) {
    if (entry.jobId === input.jobId) continue
    const sameBatch = input.batchId.length > 0 && entry.batchId === input.batchId
    for (const [position, shot] of entry.shots.entries()) {
      bump(state.busy, shot.takeKey)
      bump(state.busy, shot.itemId)
      if (sameBatch) bump(state.usedBatch, shot.takeKey)
      if (position === 0) {
        bump(state.first, shot.takeKey)
        bump(state.first, shot.itemId)
      }
      if (shot.intro) {
        bump(state.openers, shot.takeKey)
        bump(state.openers, shot.itemId)
      }
    }
  }
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

function seededRandom(jobId: string): () => number {
  const digest = createHash('sha256').update(jobId).digest()
  return mulberry32(digest.readUInt32BE(0))
}

function matchWords(scene: LibrarySelectionScene): string[] {
  const text = scene.speechText && scene.speechText.length > 0 ? scene.speechText : scene.text
  return [...new Set(text.match(MATCH_WORDS) ?? [])]
}

function resolveTag(choices: readonly string[], candidate: LibraryCandidate): ChosenTag | null {
  if (STRICT_TAGS.has(choices[0]!)) {
    return candidate.tags.includes(choices[0]!) ? { tag: choices[0]!, index: 0 } : null
  }
  const index = choices.findIndex((tag) => candidate.tags.includes(tag))
  return index >= 0 ? { tag: choices[index]!, index } : null
}

function penaltyOf(
  state: MutableState,
  context: { scene: LibrarySelectionScene; sceneIndex: number; words: readonly string[] },
  candidate: LibraryCandidate,
  chosen: ChosenTag,
  choiceCount: number,
): number {
  let penalty = choiceCount > 5 ? 0 : chosen.index * 3
  const age = state.recent.get(candidate.takeKey)
  if (age !== undefined) penalty += 10 - 0.55 * age
  penalty += BUSY_PENALTY * Math.max(get(state.busy, candidate.takeKey), get(state.busy, candidate.itemId))
  penalty += BATCH_PENALTY * get(state.usedBatch, candidate.takeKey)
  if (['page', 'flip', 'cover'].includes(chosen.tag)) {
    const previous = state.lastTags.get(chosen.tag)
    if (previous !== undefined && context.sceneIndex - previous === 1 && choiceCount > 1) {
      penalty += 4
    }
  }
  penalty += TAG_COUNT_PENALTY * get(state.counts, chosen.tag)
  for (const word of context.words) {
    if (candidate.label.includes(word)) penalty -= word.length === 1 ? 1 : 2
  }
  return penalty
}

function scoreCandidate(
  state: MutableState,
  parameters: {
    scene: LibrarySelectionScene
    sceneIndex: number
    choices: readonly string[]
    words: readonly string[]
    candidate: LibraryCandidate
    chosen: ChosenTag
    room: number
    context: SceneContext
  },
): number[] {
  const { scene, sceneIndex, choices, words, candidate, chosen, context } = parameters
  const product = choices.length > 0 && PRODUCT_CHOICES.includes(choices[0]!)
  const exact = choices.length > 0 && EXACT_CHOICES.includes(choices[0]!)
  const mismatch = (product || exact) && chosen.tag !== choices[0] ? 1 : 0
  const lead = context.itemsEmpty
    ? Math.max(get(state.first, candidate.takeKey), get(state.first, candidate.itemId))
    : 0
  const opening =
    scene.from < context.fps * OPENING_SECONDS
      ? Math.max(get(state.openers, candidate.takeKey), get(state.openers, candidate.itemId))
      : 0
  const penalty = penaltyOf(state, { scene, sceneIndex, words }, candidate, chosen, choices.length)
  return [mismatch, lead, opening, penalty, parameters.room, context.rng()]
}

function comparison(left: readonly number[], right: readonly number[]): number {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index]! !== right[index]!) return left[index]! - right[index]!
  }
  return 0
}

// 先按镜头顺序预留不同取镜键。即使多个分类指向同一片源，也只有一个名额。
function planTakes(input: SelectionInput, used: Set<string>) {
  const options = input.scenes.map((scene) => {
    const choices = choicesFor(scene)
    const keys = new Set<string>()
    const seconds = (scene.to - scene.from) / input.fps
    for (const candidate of input.candidates) {
      if (candidate.lengthSeconds >= seconds && resolveTag(choices, candidate)) keys.add(candidate.takeKey)
      // 最多只有其余 n-1 个镜头能占用这些键。
      if (keys.size === input.scenes.length) break
    }
    return keys
  })
  const owner = new Map<string, number>()
  function reserve(index: number, visited: Set<string>): boolean {
    for (const key of options[index]!) {
      if (used.has(key) || visited.has(key)) continue
      visited.add(key)
      const other = owner.get(key)
      if (other !== undefined && !reserve(other, visited)) continue
      owner.set(key, index)
      return true
    }
    return false
  }
  for (const index of options.keys()) reserve(index, new Set())

  // 释放当前预留。只有能为后续镜头另找片源时，才允许取走它的预留。
  return (index: number) => {
    for (const [key, scene] of owner) if (scene === index) owner.delete(key)
    const visited = new Set<string>()
    return (key: string): boolean => {
      const other = owner.get(key)
      if (other === undefined) return true
      visited.add(key)
      if (!reserve(other, visited)) return false
      owner.delete(key)
      return true
    }
  }
}

type RankedCandidate = { candidate: LibraryCandidate; chosen: ChosenTag; score: number[]; room: number }

function selectForScene(
  state: MutableState,
  input: SelectionInput,
  scene: LibrarySelectionScene,
  sceneIndex: number,
  context: SceneContext,
): RankedCandidate | null {
  const choices = choicesFor(scene)
  if (choices.length === 0) return null
  const durationSeconds = (scene.to - scene.from) / input.fps
  const words = matchWords(scene)
  const ranked: RankedCandidate[] = []
  for (const candidate of input.candidates) {
    if (state.seen.has(candidate.itemId) || state.usedTakes.has(candidate.takeKey)) continue
    const room = candidate.lengthSeconds - durationSeconds
    if (room < 0) continue
    const chosen = resolveTag(choices, candidate)
    if (!chosen) continue
    const score = scoreCandidate(state, {
      scene,
      sceneIndex,
      choices,
      words,
      candidate,
      chosen,
      room,
      context,
    })
    ranked.push({ candidate, chosen, score, room })
  }
  ranked.sort((a, b) => comparison(a.score, b.score))
  return ranked.find(({ candidate }) => context.claim(candidate.takeKey)) ?? null
}

function normalizedTag(tag: string, candidate: LibraryCandidate): string {
  if (tag === 'bookface' || tag === 'booktitle') return 'cover'
  if (tag === 'dog' || tag === 'cat' || tag === 'scratch') return candidate.tags[0] ?? tag
  return tag
}

function formatStart(room: number, tag: string, rng: () => number): number {
  const jitter = NO_JITTER_TAGS.has(tag) ? 0 : rng() * JITTER_SECONDS
  const start = Math.min(room, SLOT_OFFSET + jitter)
  return Math.round(start * 1000) / 1000
}

function applySelection(
  state: MutableState,
  parameters: {
    sceneIndex: number
    scene: LibrarySelectionScene
    fps: number
    rng: () => number
    picked: { candidate: LibraryCandidate; chosen: ChosenTag; room: number }
  },
): LibraryShotRecord {
  const { sceneIndex, scene, fps, rng, picked } = parameters
  const { candidate, chosen, room } = picked
  const tag = normalizedTag(chosen.tag, candidate)
  bump(state.counts, chosen.tag)
  state.seen.add(candidate.itemId)
  state.usedTakes.add(candidate.takeKey)
  state.lastTags.set(chosen.tag, sceneIndex)
  return {
    scene: sceneIndex,
    itemId: candidate.itemId,
    takeKey: candidate.takeKey,
    category: candidate.category,
    tag,
    label: candidate.label,
    startSeconds: formatStart(room, tag, rng),
    durationFrames: scene.to - scene.from,
    intro: scene.from < fps * OPENING_SECONDS,
  }
}

export function selectShots(request: SelectionInput): LibraryShotRecord[] {
  // 让同一任务的随机序列按稳定的素材编号分配，不随目录顺序变化。
  const candidates = request.candidates.toSorted((a, b) => a.itemId.localeCompare(b.itemId, 'en'))
  const input = { ...request, candidates }
  const state = emptyState()
  updateHistoryState(state, input)
  updatePendingState(state, input)
  const rng = seededRandom(input.jobId)
  const shots: LibraryShotRecord[] = []
  const claimFor = planTakes(input, state.usedTakes)
  for (const [sceneIndex, scene] of input.scenes.entries()) {
    const context: SceneContext = {
      fps: input.fps,
      rng,
      itemsEmpty: shots.length === 0,
      claim: claimFor(sceneIndex),
    }
    const picked = selectForScene(state, input, scene, sceneIndex, context)
    if (!picked) continue
    shots.push(applySelection(state, { sceneIndex, scene, fps: input.fps, rng, picked }))
  }
  return shots
}

export function candidateLength(durationMs: number): number {
  return Math.min(durationMs / 1000, MAX_CLIP_SECONDS)
}
