import { fail } from './errors.ts'
import type { CanvasScope, CanvasWorkbench } from './types.ts'
import {
  assertKeys,
  failInput,
  identifierValue,
  nameValue,
  plainRecord,
  timestampValue,
  type Fail,
} from './validate.ts'

function workbenchValue(value: unknown, label: string, failWith: Fail): CanvasWorkbench {
  if (value === 'ic' || value === 'cy' || value === 'jm') return value
  return failWith(`${label}必须是 ic、cy 或 jm`)
}

function scopeRecord(value: unknown): Record<string, unknown> {
  const record = plainRecord(value, '画布作用域', failInput)
  assertKeys(record, ['workspaceId', 'workbench', 'ownerNamespace'], [], '画布作用域', failInput)
  return record
}

export function parseCanvasScope(value: unknown): CanvasScope {
  const record = scopeRecord(value)
  return {
    workspaceId: identifierValue(record.workspaceId, '工作空间 ID', failInput),
    workbench: workbenchValue(record.workbench, '工作台', failInput),
    ownerNamespace: identifierValue(record.ownerNamespace, '命名空间', failInput),
  }
}

export function requireCanvasWorkbench(scope: CanvasScope): void {
  if (scope.workbench !== 'ic') fail('CANVAS_WORKBENCH_FORBIDDEN', '画布仅属于 IC 工作台')
}

export function parseProjectName(value: unknown): string {
  return nameValue(value, '画布名称', failInput)
}

export function parseProjectId(value: unknown): string {
  return identifierValue(value, '画布 ID', failInput)
}

export function parseExpectedVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    return failInput('项目版本必须是正整数')
  }
  return value
}

export function parseExportTimestamp(value: unknown): string {
  return timestampValue(value, '导出时间', failInput)
}
