import { checkSegmentStorage } from './jm/segments.js'
import { JmStoreConflictError } from './jm/errors.js'
import type { JmCreateTaskStoreInput, JmUpdateTaskStoreInput } from './jm-store-types.js'

export type Row = Record<string, unknown>

export function requiredRow(row: Row | null): Row {
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

export function jsonOrNull(value: unknown, dbNull: object): unknown {
  return value === null ? dbNull : value
}

export function taskTimingData(input: JmCreateTaskStoreInput, dbNull: object): Row {
  checkSegmentStorage(input.segments)
  return {
    creditBudget: input.creditBudget ?? null,
    durationSource: input.durationSource,
    expectedSeconds: input.expectedSeconds,
    timing: jsonOrNull(input.timing, dbNull),
    paceProfile: jsonOrNull(input.paceProfile, dbNull),
    paceAnalysis: jsonOrNull(input.paceAnalysis, dbNull),
    shootingMode: input.shootingMode,
    wardrobe: input.wardrobe,
    tailFrameState: jsonOrNull(input.tailFrameState, dbNull),
    generationState: jsonOrNull(input.generationState ?? null, dbNull),
    promptHistory: [...input.promptHistory],
    budgetRequests: [...input.budgetRequests],
    tourSettings: jsonOrNull(input.tourSettings, dbNull),
  }
}

function optionalPromptUpdateData(input: JmUpdateTaskStoreInput, dbNull: object): Row {
  return {
    ...(input.shootingMode === undefined ? {} : { shootingMode: input.shootingMode }),
    ...(input.wardrobe === undefined ? {} : { wardrobe: input.wardrobe }),
    ...(input.tailFrameState === undefined
      ? {}
      : { tailFrameState: jsonOrNull(input.tailFrameState, dbNull) }),
    ...(input.promptHistory === undefined ? {} : { promptHistory: [...input.promptHistory] }),
  }
}

function planUpdateData(input: JmUpdateTaskStoreInput, dbNull: object): Row {
  if (input.segments) checkSegmentStorage(input.segments)
  return {
    ...(input.segments === undefined ? {} : { segments: [...input.segments] }),
    ...(input.durationSource === undefined ? {} : { durationSource: input.durationSource }),
    ...(input.expectedSeconds === undefined ? {} : { expectedSeconds: input.expectedSeconds }),
    ...(input.timing === undefined ? {} : { timing: jsonOrNull(input.timing, dbNull) }),
    ...(input.paceProfile === undefined ? {} : { paceProfile: jsonOrNull(input.paceProfile, dbNull) }),
    ...(input.paceAnalysis === undefined ? {} : { paceAnalysis: jsonOrNull(input.paceAnalysis, dbNull) }),
  }
}

export function taskUpdateData(input: JmUpdateTaskStoreInput, dbNull: object): Row {
  return {
    name: input.name,
    script: input.script,
    scene: input.scene,
    speed: input.speed,
    budget: input.budget,
    ...(input.feeCurrency && { feeCurrency: input.feeCurrency }),
    ...(input.creditBudget === undefined ? {} : { creditBudget: input.creditBudget }),
    ...planUpdateData(input, dbNull),
    ...(input.tourSettings === undefined ? {} : { tourSettings: jsonOrNull(input.tourSettings, dbNull) }),
    ...optionalPromptUpdateData(input, dbNull),
    modelProfileKey: input.modelProfileKey,
    modelConfigVersion: input.modelConfigVersion,
    modelParameters: input.modelParameters,
    version: { increment: 1 },
    updatedAt: input.now,
  }
}
