import type { ExtractionBody } from './jm-008-reference-http-assert.mts'
import type { JmTaskView } from './jm-http-types.mts'

export type WardrobeSetup = {
  task: JmTaskView
  firstVideo: Buffer
  firstSha: string
  sourceVersionA: string
  frameA: Buffer
}

export type WardrobeExtracted = WardrobeSetup & {
  beforeVersion: number
  executionsBefore: number
  extraction: Record<string, unknown>
  firstState: Record<string, unknown>
}

export type WardrobeFirst = WardrobeExtracted & {
  afterFirst: JmTaskView
}

export type WardrobeSecond = WardrobeFirst & {
  changedCrop: ExtractionBody
}

export type WardrobeProgress = WardrobeSecond & {
  latestTask: JmTaskView
}

export type WardrobeReExtracted = WardrobeProgress & {
  reExtract: ExtractionBody
  afterReExtract: JmTaskView
}
