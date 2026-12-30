import type { WorkflowAdapter } from './adapters/contract.ts'
import { isRecord, WorkflowError } from './types.ts'
import { parseWorkflowDefinition } from './workflow-definition.ts'
import { summaryOf } from './workflow-state.ts'
import type { WorkflowStore } from '../workflow-store.ts'

function pageNumber(value: unknown, fallback: number, minimum: number): number {
  if (value === undefined) return fallback
  if (typeof value === 'string' && /^\d+$/u.test(value)) {
    const number = Number(value)
    if (Number.isSafeInteger(number) && number >= minimum) return number
  }
  throw new WorkflowError('INVALID_INPUT', '工作流分页参数不合法')
}

function catalogDefinition(raw: unknown, adapter: WorkflowAdapter) {
  try {
    return parseWorkflowDefinition(raw, adapter)
  } catch (error) {
    if (!(error instanceof WorkflowError)) throw error
    return null
  }
}

export async function workflowCatalog(
  rows: ReturnType<WorkflowStore['listWorkflows']>,
  adapter: WorkflowAdapter,
  canManage: boolean,
  query: unknown,
) {
  if (!isRecord(query)) throw new WorkflowError('INVALID_INPUT', '工作流分页参数不合法')
  const offset = pageNumber(query.offset, 0, 0)
  const limit = pageNumber(query.limit, Infinity, 1)
  const entries = []
  let visible = 0
  for await (const { workflow, definitionJson } of rows) {
    const entry = summaryOf(workflow, catalogDefinition(definitionJson, adapter))
    if (!canManage && !entry.runnable) continue
    if (visible++ < offset) continue
    entries.push(entry)
    if (entries.length === limit) break
  }
  return entries
}
