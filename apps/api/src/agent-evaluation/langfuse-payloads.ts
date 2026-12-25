import type { EvaluationBatch, EvaluationRecord, EvaluationUsage } from '../agent-evaluation-store/index.js'
import { EVALUATION_DATASET_NAME, langfuseScoreId, langfuseSpanId, langfuseTraceId } from './ids.js'

type JsonRecord = Record<string, unknown>

export type TraceSpanIds = {
  readonly traceId: string
  readonly rootSpanId: string
  readonly generationSpanId: string
  readonly toolSpanIds: readonly string[]
}

export function traceSpanIds(record: EvaluationRecord): TraceSpanIds {
  return {
    traceId: langfuseTraceId(record.id),
    rootSpanId: langfuseSpanId(record.id, 'root'),
    generationSpanId: langfuseSpanId(record.id, 'generation'),
    toolSpanIds: record.toolEvidence.map((_, index) => langfuseSpanId(record.id, `tool-${index}`)),
  }
}

export function datasetItemPayload(batch: EvaluationBatch, record: EvaluationRecord): JsonRecord {
  return {
    id: record.id,
    datasetName: EVALUATION_DATASET_NAME,
    input: record.sample,
    expectedOutput: {
      reply: record.reply,
      toolEvidence: record.toolEvidence,
      versions: record.versions,
      usage: record.usage,
    },
    metadata: {
      batchId: batch.id,
      caseKey: record.caseKey,
      recordId: record.id,
      versions: record.versions,
    },
  }
}

function attribute(key: string, value: unknown): JsonRecord {
  const stringValue = typeof value === 'string' ? value : JSON.stringify(value)
  return { key, value: { stringValue: stringValue ?? '' } }
}

function nanosOf(iso: string): string {
  const parsed = Date.parse(iso)
  const millis = Number.isNaN(parsed) ? Date.now() : parsed
  return String(millis * 1_000_000)
}

function statusOf(record: EvaluationRecord): JsonRecord {
  return record.recordStatus === 'completed' ? { code: 1 } : { code: 2 }
}

function rootSpan(batch: EvaluationBatch, record: EvaluationRecord, ids: TraceSpanIds): JsonRecord {
  return {
    traceId: ids.traceId,
    spanId: ids.rootSpanId,
    name: 'agent.evaluation',
    kind: 1,
    startTimeUnixNano: nanosOf(record.createdAt),
    endTimeUnixNano: nanosOf(record.updatedAt),
    attributes: [
      attribute('langfuse.environment', 'agent-evaluation'),
      attribute('langfuse.session.id', batch.id),
      attribute('langfuse.observation.type', 'AGENT'),
      attribute('langfuse.observation.input', JSON.stringify(record.sample)),
      attribute(
        'langfuse.observation.output',
        JSON.stringify({ reply: record.reply, toolEvidence: record.toolEvidence }),
      ),
      attribute('langfuse.observation.metadata.batchId', batch.id),
      attribute('langfuse.observation.metadata.caseKey', record.caseKey),
      attribute('langfuse.observation.metadata.recordId', record.id),
      attribute('langfuse.observation.metadata.versions', JSON.stringify(record.versions)),
      attribute('langfuse.observation.metadata.usage', JSON.stringify(record.usage)),
      attribute('langfuse.observation.metadata.recordStatus', record.recordStatus),
    ],
    status: statusOf(record),
  }
}

function usageDetails(usage: EvaluationUsage): JsonRecord {
  const details: JsonRecord = {}
  if (usage.inputTokens !== null) details.input = usage.inputTokens
  if (usage.outputTokens !== null) details.output = usage.outputTokens
  if (usage.totalTokens !== null) details.total = usage.totalTokens
  return details
}

function generationSpan(record: EvaluationRecord, ids: TraceSpanIds): JsonRecord {
  return {
    traceId: ids.traceId,
    spanId: ids.generationSpanId,
    parentSpanId: ids.rootSpanId,
    name: 'model.generation',
    kind: 1,
    startTimeUnixNano: nanosOf(record.createdAt),
    endTimeUnixNano: nanosOf(record.updatedAt),
    attributes: [
      attribute('langfuse.observation.type', 'GENERATION'),
      attribute('langfuse.observation.model.name', record.versions.modelId),
      attribute('langfuse.observation.model.provider', record.versions.provider),
      attribute('langfuse.observation.usage_details', usageDetails(record.usage)),
      attribute('langfuse.observation.input', JSON.stringify(record.sample.messages ?? [])),
      attribute('langfuse.observation.output', JSON.stringify({ text: record.reply })),
      attribute('langfuse.observation.metadata.purpose', record.versions.purpose),
      attribute('langfuse.observation.metadata.profileKey', record.versions.profileKey),
      attribute('langfuse.observation.metadata.configVersion', String(record.versions.configVersion)),
    ],
    status: statusOf(record),
  }
}

function toolSpan(record: EvaluationRecord, ids: TraceSpanIds, index: number): JsonRecord {
  const evidence = record.toolEvidence[index]!
  return {
    traceId: ids.traceId,
    spanId: ids.toolSpanIds[index]!,
    parentSpanId: ids.rootSpanId,
    name: `tool.${evidence.name}`,
    kind: 1,
    startTimeUnixNano: nanosOf(record.createdAt),
    endTimeUnixNano: nanosOf(record.updatedAt),
    attributes: [
      attribute('langfuse.observation.type', 'TOOL'),
      attribute('langfuse.observation.metadata.toolName', evidence.name),
      attribute('langfuse.observation.metadata.toolKind', evidence.kind),
      attribute(
        'langfuse.observation.input',
        JSON.stringify({ name: evidence.name, arguments: evidence.arguments }),
      ),
      attribute('langfuse.observation.output', JSON.stringify(evidence.result)),
    ],
    status: { code: 1 },
  }
}

export function otelPayload(batch: EvaluationBatch, record: EvaluationRecord, ids: TraceSpanIds): JsonRecord {
  const spans: JsonRecord[] = [rootSpan(batch, record, ids), generationSpan(record, ids)]
  for (let index = 0; index < record.toolEvidence.length; index += 1) {
    spans.push(toolSpan(record, ids, index))
  }
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [attribute('service.name', 'optisensus-agent-evaluation')],
        },
        scopeSpans: [
          {
            scope: { name: 'optisensus.agent.evaluation', version: '1.0.0' },
            spans,
          },
        ],
      },
    ],
  }
}

export function baseScores(
  batch: EvaluationBatch,
  record: EvaluationRecord,
  ids: TraceSpanIds,
): JsonRecord[] {
  const metadata = { batchId: batch.id, caseKey: record.caseKey, recordId: record.id }
  return [
    {
      id: langfuseScoreIdOf(record.id, 'generation_succeeded'),
      traceId: ids.traceId,
      observationId: ids.rootSpanId,
      name: 'generation_succeeded',
      value: record.recordStatus === 'completed' ? 1 : 0,
      dataType: 'BOOLEAN',
      environment: 'agent-evaluation',
      metadata,
    },
    {
      id: langfuseScoreIdOf(record.id, 'tool_evidence'),
      traceId: ids.traceId,
      observationId: ids.rootSpanId,
      name: 'tool_evidence',
      value: record.toolEvidence.length > 0 ? 1 : 0,
      dataType: 'BOOLEAN',
      environment: 'agent-evaluation',
      metadata,
    },
  ]
}

export function reviewScores(record: EvaluationRecord, ids: TraceSpanIds): JsonRecord[] {
  if (record.reviewVerdict === null || record.reviewScore === null) return []
  const metadata = {
    batchId: record.batchId,
    caseKey: record.caseKey,
    recordId: record.id,
    reviewRevision: record.reviewRevision,
  }
  const comment = record.reviewComment ?? ''
  return [
    {
      id: langfuseScoreIdOf(record.id, 'human_review_verdict'),
      traceId: ids.traceId,
      observationId: ids.rootSpanId,
      name: 'human_review_verdict',
      value: record.reviewVerdict,
      dataType: 'CATEGORICAL',
      environment: 'agent-evaluation',
      comment,
      metadata,
    },
    {
      id: langfuseScoreIdOf(record.id, 'human_review_score'),
      traceId: ids.traceId,
      observationId: ids.rootSpanId,
      name: 'human_review_score',
      value: record.reviewScore,
      dataType: 'NUMERIC',
      environment: 'agent-evaluation',
      comment,
      metadata,
    },
  ]
}

function langfuseScoreIdOf(recordId: string, name: string): string {
  return langfuseScoreId(recordId, name)
}
