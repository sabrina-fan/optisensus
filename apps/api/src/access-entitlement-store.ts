import type { BusinessModels } from '@optisensus/database'
import type { WorkbenchKind } from './access-policy.js'
import { entitlementView, type EntitlementRecord } from './access-records.js'

export async function entitlementsForWorkspace(
  businessClient: BusinessModels,
  workspaceId: string,
): Promise<EntitlementRecord[]> {
  const rows = await businessClient.workbenchEntitlement.findMany({
    where: { workspaceId },
    orderBy: { workbench: 'asc' },
  })
  return rows.map(entitlementView)
}

export async function entitlementFor(
  businessClient: BusinessModels,
  workspaceId: string,
  workbench: string,
): Promise<EntitlementRecord | null> {
  const row = await businessClient.workbenchEntitlement.findFirst({ where: { workspaceId, workbench } })
  return row ? entitlementView(row) : null
}

export async function entitlementByNamespace(
  businessClient: BusinessModels,
  ownerNamespace: string,
): Promise<EntitlementRecord | null> {
  const row = await businessClient.workbenchEntitlement.findFirst({ where: { ownerNamespace } })
  return row ? entitlementView(row) : null
}

export async function createEntitlement(
  businessClient: BusinessModels,
  input: { id: string; workspaceId: string; ownerNamespace: string; workbench: WorkbenchKind },
): Promise<EntitlementRecord> {
  const row = await businessClient.workbenchEntitlement.create({
    data: {
      id: input.id,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      workbench: input.workbench,
    },
  })
  return entitlementView(row)
}

export async function deleteEntitlement(
  businessClient: BusinessModels,
  workspaceId: string,
  workbench: string,
): Promise<boolean> {
  const result = await businessClient.workbenchEntitlement.deleteMany({ where: { workspaceId, workbench } })
  return result.count > 0
}
