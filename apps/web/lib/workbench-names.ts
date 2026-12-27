import type { WorkbenchKind } from './workbench-model.ts'

export const workbenchNames = {
  ic: '无限画布',
  cy: 'CY·Studio',
  jm: '即梦工作台',
} as const satisfies Record<WorkbenchKind, string>
