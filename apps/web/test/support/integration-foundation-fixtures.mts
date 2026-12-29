export const entryPath = '/workbench/integration?workspaceId=ws-synth&workbench=ic&projectId=project-one'
export const version = {
  versionId: 'av-synth-1',
  fileName: '合成样片.png',
  versionNumber: 1,
  byteSize: 24,
  contentType: 'image/png',
  sha256: 'a'.repeat(64),
  createdAt: '2026-12-29T00:00:00Z',
}
export const asset = {
  id: 'asset-synth-1',
  projectId: 'project-one',
  name: '合成样片',
  category: 'image',
  purpose: 'reference',
  status: 'active',
  versionCount: 1,
  currentVersion: version,
  canWrite: true,
}
export const user = { id: 'user-synth-1', name: '合成用户', email: 'synth@example.test' }
export const workspacesPayload = {
  status: 'ok',
  workspaces: [
    {
      id: 'ws-synth',
      name: '合成空间',
      workbenches: [
        {
          workbench: 'ic',
          label: 'IC 工作台',
          role: 'member',
          entitlementId: 'ent-synth-1',
          canConfigure: false,
          canManageMembers: false,
          canWrite: true,
          projects: [
            {
              id: 'project-one',
              name: '合成项目一',
              updatedAt: '2026-12-29T00:00:00Z',
              version: 1,
              canWrite: true,
            },
          ],
        },
      ],
    },
  ],
}
function taskPayload(status: string, progress: number, executionId: string | null, usageId: string | null) {
  return {
    status: 'ok',
    task: {
      id: 'tsk-synth-1',
      status,
      progress,
      executionId,
      usageId,
      source: { objectVersion: 'obj-av-synth-1' },
      writePolicy: { contentType: 'image/png', maxBytes: 65536 },
    },
  }
}
export const taskAccepted = taskPayload('accepted', 0, null, null)
export const taskSucceeded = taskPayload('succeeded', 100, 'exec-synth-1', 'usage-synth-1')
export const emptyUsage = {
  status: 'ok',
  totals: { limitAmount: 0, reservedAmount: 0, settledAmount: 0, reversedAmount: 0, availableAmount: 0 },
  counts: { accounts: 0, reservations: 0, ledgerEntries: 0 },
  accounts: [],
  reservations: [],
  ledgerEntries: [],
}
