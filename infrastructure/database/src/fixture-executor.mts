type Row = Record<string, unknown>

type ExecutorSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

export function executorFixtureRows(seed: ExecutorSeed): { executorJobs: Row[] } {
  return {
    executorJobs: [
      {
        id: `executor-job-${seed.label}-ic`,
        workspaceId: seed.workspaceId,
        ownerNamespace: seed.ownerNamespace('ic'),
        workbench: 'ic',
        projectId: `project-${seed.label}-ic`,
        queue: 'render',
        heavy: false,
        status: 'succeeded',
        cpuCores: 1,
        memoryBytes: BigInt(64),
        tempDiskBytes: BigInt(128),
        gpuSlots: 0,
        gpuMemoryBytes: BigInt(0),
        reservedCpuCores: 0,
        reservedMemoryBytes: BigInt(0),
        reservedTempDiskBytes: BigInt(0),
        reservedGpuSlots: 0,
        reservedGpuMemoryBytes: BigInt(0),
        queueSeq: BigInt(1),
        createdByUserId: `user-${seed.label}`,
        createdAt: CREATED_AT,
        updatedAt: UPDATED_AT,
        startedAt: CREATED_AT,
        terminalAt: UPDATED_AT,
        errorCode: null,
      },
    ],
  }
}
