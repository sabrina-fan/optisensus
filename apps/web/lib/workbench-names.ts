import type { WorkbenchEntry, WorkbenchKind } from './workbench-model.ts'

export const workbenchNames = {
  ic: '无限画布',
  cy: 'CY·Studio',
  jm: '即梦工作台',
} as const satisfies Record<WorkbenchKind, string>

const order = Object.keys(workbenchNames)

export function orderedWorkbenches(entries: readonly WorkbenchEntry[]) {
  return entries.toSorted((a, b) => order.indexOf(a.workbench) - order.indexOf(b.workbench))
}
