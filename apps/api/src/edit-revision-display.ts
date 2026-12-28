import { EditApprovalError } from './edit-approval/errors.js'
import { displayChoices } from './edit-approval/display.js'
import { eventDraft } from './edit-approval/fresh-state.js'
import { persistResult } from './edit-approval-http-helpers.js'
import { editApprovalScopeOf, type EditApprovalHttpScope } from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import type { EditApprovalStore } from './edit-approval-store.js'
import { EditRevisionError } from './edit-revision/errors.js'

export function displayChoice(flow: EditApprovalFlowRecord, slot: string) {
  const choice = displayChoices(flow.state).find((c) => c.slot === slot)
  if (!choice || flow.stage !== 'screenshots')
    throw new EditRevisionError('EDIT_REVISION_STALE', '该排版已失效，请重新选择')
  return choice
}
export async function setDisplayFrame(
  store: EditApprovalStore,
  ctx: { scope: EditApprovalHttpScope; flow: EditApprovalFlowRecord },
  slot: string,
  frame: number | null,
) {
  const { scope, flow } = ctx
  const choice = displayChoice(flow, slot)
  if (frame !== null && (!Number.isSafeInteger(frame) || frame < choice.start || frame >= choice.end))
    throw new EditRevisionError('EDIT_REVISION_STALE', '所选帧不在当前片段内，请重新选择')
  const manualFrames = { ...flow.state.manualFrames }
  if ((manualFrames[slot] ?? null) === frame) return { version: flow.version }
  if (frame === null) delete manualFrames[slot]
  else manualFrames[slot] = frame
  const version = flow.version + 1
  const meta = { actorUserId: scope.userId, now: new Date().toISOString() }
  const event = eventDraft({
    ...meta,
    flowVersion: version,
    stage: 'screenshots',
    action: 'rechoose',
    outcome: 'recorded',
    detail: { slot, frame, previousVersion: flow.version },
  })
  const state = { ...flow.state, manualFrames }
  try {
    await persistResult(
      store,
      editApprovalScopeOf(scope),
      flow,
      { flow: { version, stage: 'screenshots', state }, event },
      meta,
    )
  } catch (error) {
    if (error instanceof EditApprovalError)
      throw new EditRevisionError('EDIT_REVISION_STALE', '审批版本已变化，请重新选择展示帧')
    throw error
  }
  return { version }
}
