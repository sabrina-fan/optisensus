import { buildInsertions, buildPlan } from './plan.ts'
import { proofread } from './proofread.ts'
import { analyzePunctuation } from './punctuation.ts'
import { applyFinalCues, normalizeRecognizedCues, validateSourceText, validateTimeline } from './source.ts'
import type {
  AnalyzeManuscriptInput,
  CueInput,
  FinalCueInput,
  InsertionInput,
  ManuscriptAnalysis,
  ManuscriptAssetRef,
  ManuscriptPlan,
  ManuscriptSnapshot,
  ManuscriptSource,
  ManuscriptTimeline,
} from './types.ts'

export type SnapshotBuildInput = {
  source: ManuscriptSource
  timeline: ManuscriptTimeline
  cueInputs: readonly CueInput[]
  finalCues: readonly FinalCueInput[]
  insertionInputs: readonly InsertionInput[]
  assets: ReadonlyMap<string, ManuscriptAssetRef>
}

export type SnapshotBuildResult = {
  snapshot: ManuscriptSnapshot
  plan: ManuscriptPlan
}

export function buildSnapshot(input: SnapshotBuildInput): SnapshotBuildResult {
  const { source, timeline, cueInputs, finalCues, insertionInputs, assets } = input
  const recognizedCues = normalizeRecognizedCues(cueInputs, timeline)
  const proof = proofread(recognizedCues, source.text)
  const cues = applyFinalCues(recognizedCues, proof.autoTexts, finalCues)
  const punctuation = analyzePunctuation(source.text)
  const insertions = buildInsertions(timeline, insertionInputs, assets)
  const snapshot: ManuscriptSnapshot = {
    formatVersion: 1,
    source,
    timeline,
    alignment: {
      mode: proof.mode,
      similarity: proof.similarity,
      corrections: proof.corrections,
    },
    recognizedCues,
    cues,
    punctuation,
    insertions,
  }
  return { snapshot, plan: buildPlan(timeline, insertions) }
}

export function analyzeManuscript(input: AnalyzeManuscriptInput): ManuscriptAnalysis {
  const timeline = validateTimeline(input.timeline)
  const text = validateSourceText(input.text)
  const recognizedCues = normalizeRecognizedCues(input.recognizedCues, timeline)
  const proof = proofread(recognizedCues, text)
  const cues = applyFinalCues(recognizedCues, proof.autoTexts, [])
  const punctuation = analyzePunctuation(text)
  return {
    mode: proof.mode,
    similarity: proof.similarity,
    corrections: proof.corrections,
    punctuation,
    cues,
  }
}
