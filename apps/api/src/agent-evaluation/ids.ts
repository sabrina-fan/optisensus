import { createHash } from 'node:crypto'

export const EVALUATION_DATASET_NAME = 'optisensus-agent-evaluation'

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function evaluationRecordId(batchId: string, caseKey: string): string {
  return `evr_${digest(`evaluation-record\n${batchId}\n${caseKey}`).slice(0, 32)}`
}

export function langfuseTraceId(recordId: string): string {
  return digest(`optisensus-agent-evaluation\ntrace\n${recordId}`).slice(0, 32)
}

export function langfuseSpanId(recordId: string, suffix: string): string {
  return digest(`optisensus-agent-evaluation\nspan\n${recordId}\n${suffix}`).slice(0, 16)
}

export function langfuseScoreId(recordId: string, name: string): string {
  return digest(`optisensus-agent-evaluation\nscore\n${recordId}\n${name}`).slice(0, 32)
}
