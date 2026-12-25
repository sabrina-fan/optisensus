import { EditApprovalError } from './errors.ts'
import type { EditApprovalStage } from './types.ts'

const STAGE_ORDER: Readonly<Record<EditApprovalStage, number>> = {
  screenshots: 0,
  sample: 1,
  final: 2,
}

function isEditApprovalStage(value: unknown): value is EditApprovalStage {
  return value === 'screenshots' || value === 'sample' || value === 'final'
}

export function resumePlanFor(stage: EditApprovalStage, targetStage: EditApprovalStage): EditApprovalStage[] {
  if (!isEditApprovalStage(stage) || !isEditApprovalStage(targetStage)) {
    throw new EditApprovalError('EDIT_APPROVAL_TARGET_INVALID', '暂停目标阶段不合法')
  }
  if (STAGE_ORDER[targetStage] < STAGE_ORDER[stage]) {
    throw new EditApprovalError('EDIT_APPROVAL_TARGET_INVALID', '暂停目标阶段不能早于当前阶段')
  }
  const plan: EditApprovalStage[] = []
  if (stage === 'screenshots' && targetStage === 'sample') plan.push('screenshots')
  if (stage === 'screenshots' && targetStage === 'final') plan.push('screenshots', 'sample')
  if (stage === 'sample' && targetStage === 'final') plan.push('sample')
  return plan
}
