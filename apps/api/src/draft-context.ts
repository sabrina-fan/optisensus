import { accessFail } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import type { DraftRecord } from './draft-records.js'
import type { DraftScope } from './draft-store.js'
import type { AssetRoute } from './asset-views.js'

export async function draftContext(
  kernel: AssetKernel,
  route: AssetRoute,
  action: string,
  write: boolean,
): Promise<AssetContext> {
  const context = await kernel.requireProject(route, action)
  if (write) kernel.requireWrite(context, action)
  return context
}

export function draftScope(context: AssetContext): DraftScope {
  return {
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    workbench: context.entitlement.workbench,
    projectId: context.project.id,
  }
}

function draftNotFound(): never {
  accessFail('DRAFT_NOT_FOUND', '草稿不存在或无权访问', 404, 'draft_not_found')
}

export async function loadDraft(context: AssetContext, draftId: string): Promise<DraftRecord> {
  if (typeof draftId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/u.test(draftId)) {
    draftNotFound()
  }
  const draft = await context.assetStore.draftById(draftId, draftScope(context))
  if (!draft) draftNotFound()
  return draft
}

export function draftAuthorizationTtlMs(): number {
  const raw = process.env.OPTISENSUS_DRAFT_AUTHORIZATION_TTL_SECONDS
  const seconds = raw === undefined ? 1800 : Number(raw)
  if (!Number.isFinite(seconds) || seconds <= 0) return 1800 * 1000
  return Math.min(Math.max(seconds, 1), 86_400) * 1000
}

export function draftFail(code: string, message: string, status: number, reason: string): never {
  accessFail(code, message, status, reason)
}
