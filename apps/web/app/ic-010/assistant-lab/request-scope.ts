import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { AssistantGrant, TurnScope } from './assistant-types.ts'
import type { ToolMode } from './assistant-api.ts'

type DialogSlotInput = {
  workspaceId: string
  canvasId: string
  canvasVersion: number
  selectedGrantId: string
  profile: ModelCapability | undefined
  toolMode: ToolMode
}

export function dialogSlot(input: DialogSlotInput): string {
  return (
    'ica-thread:' +
    JSON.stringify([
      input.workspaceId,
      input.canvasId,
      input.canvasVersion,
      input.selectedGrantId,
      input.profile?.profileKey,
      input.profile?.configVersion,
      ...(input.toolMode === 'native' ? [] : [input.toolMode]),
    ])
  )
}

export function conversationKey(input: {
  workspaceId: string
  canvasId: string | undefined
  canvasVersion: number | undefined
  grantSwitch: number
  profileSwitch: number
}): string {
  return JSON.stringify([
    input.workspaceId,
    input.canvasId,
    input.canvasVersion,
    input.grantSwitch,
    input.profileSwitch,
  ])
}

export function mediaConversationKey(input: {
  workspaceId: string
  canvasId: string
  canvasVersion: number
  grantId: string
  grantRevision: number
  profileSwitch: number
}): string {
  return JSON.stringify([
    input.workspaceId,
    input.grantRevision,
    input.canvasId,
    input.canvasVersion,
    input.grantId,
    input.profileSwitch,
  ])
}

export function runRequestScope(input: {
  workspaceId: string
  canvasId: string
  canvasVersion: number
  profile: ModelCapability | undefined
  selectedGrantId: string
  grant: AssistantGrant | undefined
  toolMode: ToolMode
  dialogSlot: string
  dialogKey: string
  turnScope: TurnScope
  selectedNodeIds: readonly string[]
  approval: string
  summaryAccepted: boolean
}): string {
  return JSON.stringify([
    input.workspaceId,
    input.canvasId,
    input.canvasVersion,
    input.profile?.profileKey ?? null,
    input.profile?.modelId ?? null,
    input.profile?.configVersion ?? null,
    input.selectedGrantId,
    input.grant?.revision ?? null,
    input.toolMode,
    input.dialogSlot,
    input.dialogKey,
    input.turnScope.mode,
    'id' in input.turnScope ? input.turnScope.id : null,
    input.selectedNodeIds,
    input.approval,
    input.summaryAccepted,
  ])
}
