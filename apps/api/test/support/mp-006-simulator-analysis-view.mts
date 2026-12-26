import type { SimAnalysisRecord } from './mp-006-simulator-types.mts'
import { reviewAnalysisEvidence, speechAnalysisEvidence } from './mp-006-analysis-fixtures.mts'
import { normalizedAudio } from './mp-006-simulator-view.mts'

function cloneEvidence(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>
}

function simulatedEvidence(
  record: SimAnalysisRecord,
  outcome?: 'speech' | 'review',
): Record<string, unknown> {
  if (record.scenario?.evidence !== undefined) return cloneEvidence(record.scenario.evidence)
  const options = {
    silence: record.analysisOptions.silence,
    voice: record.analysisOptions.voice,
    normalized: record.normalization,
  }
  const review = outcome === 'review' || (outcome === undefined && record.profileKey.includes('review'))
  return review ? reviewAnalysisEvidence(options) : speechAnalysisEvidence(options)
}

function responseAnalysisOptions(record: SimAnalysisRecord): Record<string, unknown> {
  const override = record.scenario?.analysisOptions?.silence
  if (override === undefined) return record.analysisOptions as unknown as Record<string, unknown>
  return {
    ...record.analysisOptions,
    silence: { ...record.analysisOptions.silence, ...override },
  }
}

function durationPtsOf(record: SimAnalysisRecord): number {
  const durationMs = record.scenario?.durationMs
  return durationMs === undefined ? 96000 : durationMs * 16
}

export function analysisView(
  record: SimAnalysisRecord,
  outcome?: 'speech' | 'review',
): Record<string, unknown> {
  const succeeded = record.status === 'succeeded'
  const cancelled = record.status === 'cancelled'
  return {
    analysisId: record.id,
    usageId: `usage_${record.id}`,
    status: record.status,
    cancelRequested: record.cancelRequested,
    purpose: record.purpose,
    profileKey: record.profileKey,
    parameters: record.parameters,
    source: {
      objectVersion: record.source.objectVersion,
      sha256: record.source.sha256,
      byteSize: record.source.byteSize,
    },
    normalization: {
      format: 'wav',
      sampleRate: record.normalization.sampleRate,
      channels: record.normalization.channels,
    },
    analysisOptions: responseAnalysisOptions(record),
    normalizedAudio: succeeded ? normalizedAudio(record, durationPtsOf(record)) : null,
    normalizationExecutionId: cancelled ? null : 'run_sim_0001',
    // 该场景已进入供应商处理，后续只读查询应继续查原调用。
    modelInvocationId: succeeded || record.status === 'analyzing' ? 'inv_sim_0001' : null,
    analysis: succeeded ? simulatedEvidence(record, outcome) : null,
    error: record.error,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
  }
}
