import type { HistoryItem, HistoryOutput } from '../lib/generation-history-client.ts'
import { fullCapabilities } from './support/video-generation-fixtures.mts'
import { root, target, time } from './business-ic-canvas-offline.mts'

export const historyProject = root + '/projects/p%2B1'
export const historyAccount = '/api/workbench'
export const historyActor = { user: { id: 'alice' } }
export const voiceModel = { provider: 'bailian', modelId: 'cosyvoice-v3.5-plus' }

export function signal() {
  return new AbortController().signal
}

export function historyFile(kind: 'image' | 'video', fileName?: string): HistoryOutput {
  return {
    assetId: 'a/1',
    versionId: 'v+3',
    fileName: fileName ?? (kind === 'image' ? 'out.png' : 'out.mp4'),
    contentType: kind === 'image' ? 'image/png' : 'video/mp4',
    byteSize: 4,
  }
}

export function historyRow(file: HistoryOutput): HistoryItem {
  return {
    id: 'order',
    version: 7,
    mine: true,
    createdAt: time,
    model: 'model',
    state: 'succeeded',
    protectedReason: null,
    trashedAt: null,
    reviewAfter: null,
    outputs: [file],
  }
}

export function projectAccess() {
  return {
    workspace: { id: target.workspaceId },
    workbench: 'ic',
    canWrite: true,
    projects: [{ id: target.projectId, canWrite: true }],
  }
}

export function voiceProfiles() {
  return [
    fullCapabilities({
      ...voiceModel,
      profileKey: 'enroll',
      purpose: 'speech.enroll',
      capabilities: ['speech.enroll'],
      parameters: {},
    }),
    fullCapabilities({
      ...voiceModel,
      profileKey: 'clone',
      purpose: 'speech.synthesize',
      capabilities: ['speech.clone', 'audio.synthesize'],
      parameters: { voice: { type: 'string', required: true }, rate: { type: 'number', required: false } },
    }),
  ]
}
