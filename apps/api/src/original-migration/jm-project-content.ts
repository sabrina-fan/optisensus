import { isRecord, safeFieldPath, sanitizeValue } from './util.ts'

// 只把创作内容带入可编辑任务。原始执行、金额和归属信息留在来源归档中。
const historyOnly = new Set([
  'budget',
  'spent',
  'cost',
  'budget_cny',
  'spent_cny',
  'cost_cny',
  'credit_budget',
  'budget_requests',
  'budgetRequests',
  'file',
  'record_key',
  'submitted_at',
  'order_id',
  'task_id',
  'taskId',
  'projectId',
  'project_id',
  'output',
  'finished_file',
  'generation_state',
  'generationState',
])

function removeHistory(value: unknown, path: string, unmapped: string[]) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => removeHistory(item, `${path}[${index}]`, unmapped))
    return
  }
  if (!isRecord(value)) return
  for (const [key, child] of Object.entries(value)) {
    const field = `${path}.${safeFieldPath(key)}`
    if (historyOnly.has(key)) {
      unmapped.push(field)
      delete value[key]
    } else if (key === 'status' && child !== 'draft' && /segments\[\d+\]$/u.test(path)) {
      unmapped.push(field)
      value[key] = 'draft'
    } else {
      removeHistory(child, field, unmapped)
    }
  }
}

export function sanitizedRecord(value: unknown, path: string, unmapped: string[]) {
  const sanitized = sanitizeValue(value)
  unmapped.push(...sanitized.excludedFields.map((field) => `${path}.${field}`))
  if (!isRecord(sanitized.value)) return {}
  removeHistory(sanitized.value, path, unmapped)
  return sanitized.value
}
