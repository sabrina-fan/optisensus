import type { HypitLedger, MediaOrder, Progress } from '../../src/canvas-assistant/hypit-ledger.ts'
export const { runOutput } = (await import(
  new URL('../../dist/canvas-assistant/hypit-run.js', import.meta.url).href
)) as typeof import('../../src/canvas-assistant/hypit-run.ts')
export const mediaSource = {
  workspaceId: 'w',
  ownerNamespace: 'ns',
  workbench: 'ic' as const,
  userId: 'u',
  canvasId: 'c',
  jobId: 'job',
  projectId: 'p',
  expectedVersion: 1,
  grantId: 'g',
  grantRevision: 1,
  profileKey: 'model',
  nodeId: 'n',
  assetId: 'a',
  versionId: 'original',
  sha256: 'a'.repeat(64),
  byteSize: 120,
}
export const caller = { ownerNamespace: 'ns', actorId: 'u' }
export const context = {
  namespace: 'ns',
  actorId: 'u',
  clientId: 'business',
  tenantId: 'tenant',
  environment: 'test',
  traceId: 'trace',
}
export function syntheticLedger(order: MediaOrder) {
  let progress: Progress = { jobs: [], pages: [] }
  const ledger: HypitLedger = {
    claim: async () => ({
      kind: 'leased',
      lease: { key: order, fence: '1' },
      progress: structuredClone(progress),
    }),
    save: async (_, p) => {
      progress = structuredClone(p)
    },
    read: async () => null,
  }
  return { ledger, progress: () => progress }
}
