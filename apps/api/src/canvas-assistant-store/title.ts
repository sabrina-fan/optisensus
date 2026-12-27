import type { BusinessModels } from '@optisensus/database'
import {
  assistantFail,
  type AssistantGrantRecord,
  type AssistantOperation,
} from '../canvas-assistant/index.js'
import { appendAuditRecord } from './audit.js'
import { scopeWhere, type ChangeTargetInput, type Row } from './records.js'
import type { TurnScope } from '../canvas-assistant/turn-scope.js'

function suggestedTitle(change: Row) {
  const first = (change.operations as AssistantOperation[])[0]
  if (first?.tool !== 'create_primary_script_node' || first.kind !== 'write') return undefined
  return first.suggestedProjectTitle
}

export async function confirmedTitle(
  tx: BusinessModels,
  grant: AssistantGrantRecord,
  change: Row,
  canvas: Row,
  { mode, adopt }: { mode: TurnScope['mode'] | undefined; adopt: true | undefined },
) {
  const before = String(canvas.name)
  const title = suggestedTitle(change)
  if (!title || mode !== 'edit' || (change.beforeDocument as Row).autoTitlePending !== true) {
    if (adopt)
      return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '只有待命名画布的首次普通主稿提案可以采纳标题')
    return undefined
  }
  // Record both decisions so a missing receipt cannot silently turn adoption into a document-only undo.
  const after = adopt ? title : before
  await appendAuditRecord(tx, {
    scope: grant,
    canvasId: grant.canvasId,
    grantId: grant.id,
    changeId: String(change.id),
    action: 'change.title',
    outcome: 'ok',
    details: {
      adopted: !!adopt,
      titleReceipt: { before, after, title, version: Number(canvas.version) + 1 },
    },
  })
  return adopt ? title : undefined
}

export async function restoredTitle(tx: BusinessModels, input: ChangeTargetInput, change: Row, canvas: Row) {
  const title = suggestedTitle(change)
  const audit = await tx.canvasAssistantAudit.findFirst({
    where: {
      ...scopeWhere(input.scope),
      canvasId: input.canvasId,
      grantId: String(change.grantId),
      changeId: input.changeId,
      action: 'change.title',
      outcome: 'ok',
    },
    select: { details: true },
  })
  if (!audit && !title) return undefined
  return previousName((audit?.details as Row | undefined)?.titleReceipt as Row | undefined, title, canvas)
}

function previousName(receipt: Row | undefined, title: string | undefined, canvas: Row) {
  if (
    !receipt ||
    !title ||
    receipt.title !== title ||
    receipt.version !== canvas.version ||
    receipt.after !== canvas.name ||
    typeof receipt.before !== 'string'
  )
    return assistantFail('ASSISTANT_CHANGE_STALE', '标题回执与当前画布不符，无法撤销')
  return receipt.before
}
