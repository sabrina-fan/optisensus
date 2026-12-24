import { TemplateError } from './errors.ts'
import type { TemplateKind, Workbench } from './types.ts'

const kindWorkbench: Record<TemplateKind, Workbench> = {
  workflow: 'ic',
  'editing-style': 'cy',
  narration: 'jm',
}

export function assertKindWorkbench(workbench: Workbench, kind: TemplateKind): void {
  if (kindWorkbench[kind] !== workbench) {
    throw new TemplateError('TEMPLATE_KIND_MISMATCH', 'template kind belongs to another workbench')
  }
}
