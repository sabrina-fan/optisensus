import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import type {
  AssistantAuditView,
  AssistantChangeDetail,
  AssistantChangeStatus,
  AssistantChangeView,
  AssistantGrantRecord,
  AssistantGrantView,
  AssistantScope,
} from '../canvas-assistant/index.js'
import type { CanvasProject } from '../canvas/index.js'
import { appendAuditRecord, listAuditRecords, type AppendAuditInput } from './audit.js'
import {
  confirmChangeRecord,
  createChangeRecord,
  getChangeRecord,
  listChangeRecords,
  rejectChangeRecord,
  undoChangeRecord,
  type ConfirmChangeInput,
  type CreateChangeRecordInput,
  type UndoChangeInput,
} from './changes.js'
import {
  createGrantRecord,
  findGrantByTokenHash,
  getGrantRecord,
  listGrantRecords,
  revokeGrantRecord,
  type CreateGrantRecordInput,
  type RevokeGrantInput,
} from './grants.js'

import { beginTurn, readTurn, finishTurn } from './turns.js'
export type CanvasAssistantStore = {
  beginTurn(input: Parameters<typeof beginTurn>[1]): ReturnType<typeof beginTurn>
  readTurn(key: Parameters<typeof readTurn>[1]): ReturnType<typeof readTurn>
  finishTurn(input: Parameters<typeof finishTurn>[1]): ReturnType<typeof finishTurn>
  createGrant(input: CreateGrantRecordInput): Promise<AssistantGrantView>
  listGrants(input: { scope: AssistantScope; canvasId: string }): Promise<AssistantGrantView[]>
  getGrant(input: {
    scope: AssistantScope
    canvasId: string
    grantId: string
  }): Promise<AssistantGrantRecord | null>
  findGrantByTokenHash(tokenHash: string): Promise<AssistantGrantRecord | null>
  revokeGrant(input: RevokeGrantInput): Promise<AssistantGrantView>
  createChange(input: CreateChangeRecordInput): Promise<AssistantChangeView>
  listChanges(input: {
    scope: AssistantScope
    canvasId: string
    status?: AssistantChangeStatus
    limit: number
  }): Promise<AssistantChangeView[]>
  getChange(input: {
    scope: AssistantScope
    canvasId: string
    changeId: string
  }): Promise<AssistantChangeDetail>
  confirmChange(input: ConfirmChangeInput): Promise<{ change: AssistantChangeView; canvas: CanvasProject }>
  undoChange(input: UndoChangeInput): Promise<{ change: AssistantChangeView; canvas: CanvasProject }>
  rejectChange(input: {
    scope: AssistantScope
    canvasId: string
    changeId: string
  }): Promise<AssistantChangeView>
  appendAudit(input: AppendAuditInput): Promise<void>
  listAudit(input: {
    scope: AssistantScope
    canvasId: string
    action?: string
    outcome?: 'ok' | 'denied' | 'error'
    limit: number
  }): Promise<AssistantAuditView[]>
  disconnect(): Promise<void>
}

export async function connectCanvasAssistantStore(canvasUrl: string): Promise<CanvasAssistantStore> {
  const client: ConnectedBusinessClient = await connectGeneratedClient('business', canvasUrl)
  return {
    beginTurn: (input) => beginTurn(client, input),
    readTurn: (key) => readTurn(client, key),
    finishTurn: (input) => finishTurn(client, input),
    createGrant: (input) => createGrantRecord(client, input),
    listGrants: (input) => listGrantRecords(client, input),
    getGrant: (input) => getGrantRecord(client, input),
    findGrantByTokenHash: (tokenHash) => findGrantByTokenHash(client, tokenHash),
    revokeGrant: (input) => revokeGrantRecord(client, input),
    createChange: (input) => createChangeRecord(client, input, 'direct'),
    listChanges: (input) => listChangeRecords(client, input),
    getChange: (input) => getChangeRecord(client, input),
    confirmChange: (input) => confirmChangeRecord(client, input),
    undoChange: (input) => undoChangeRecord(client, input),
    rejectChange: (input) => rejectChangeRecord(client, input),
    appendAudit: (input) => appendAuditRecord(client, input),
    listAudit: (input) => listAuditRecords(client, input),
    disconnect: () => client.$disconnect(),
  }
}
