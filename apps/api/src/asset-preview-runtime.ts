import { randomUUID } from 'node:crypto'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import { canWriteRole } from './access-policy.js'
import { PreviewCacheStore, previewScopeHash } from './asset-preview-cache.js'
import type { PreviewPolicyScope, PreviewPolicySource } from './asset-preview-cache-policy.js'
import { resolvePreviewConfig, type PreviewConfig } from './asset-preview-config.js'
import { PreviewKeyLock } from './asset-preview-lock.js'
import type { VersionLinkRecord } from './asset-records.js'
import type { PlatformContext } from './mp-003-contract.js'
import type { PlatformMediaClient } from './mp-003-client.js'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.js'

export type PreviewRun = {
  readonly kernel: AssetKernel
  readonly context: AssetContext
  readonly config: PreviewConfig
  readonly store: PreviewCacheStore
  readonly platform: PlatformAssetsClient
  readonly media: PlatformMediaClient
  readonly caller: PlatformCaller
  readonly mediaContext: PlatformContext
  readonly scopeHash: string
  readonly policyScope: PreviewPolicyScope
  readonly source: PreviewPolicySource
  readonly link: VersionLinkRecord
}

const locks = new PreviewKeyLock()

export function withPreviewLock<T>(run: PreviewRun, task: () => Promise<T>): Promise<T> {
  const key = `${run.config.cacheDir}\u0000${run.scopeHash}\u0000${run.link.sha256}`
  return locks.run(key, task)
}

export function previewRunOf(
  kernel: AssetKernel,
  context: AssetContext,
  link: VersionLinkRecord,
): PreviewRun {
  const config = resolvePreviewConfig(process.env)
  const policyScope: PreviewPolicyScope = {
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    workbench: context.entitlement.workbench,
    projectId: context.project.id,
    userId: context.userId,
    role: context.membership.role,
    canWrite: canWriteRole(context.membership.role),
  }
  const scopeHash = previewScopeHash({
    workspaceId: policyScope.workspaceId,
    ownerNamespace: policyScope.ownerNamespace,
    userId: policyScope.userId,
    workbench: policyScope.workbench,
    projectId: policyScope.projectId,
  })
  return {
    kernel,
    context,
    config,
    store: new PreviewCacheStore(config.cacheDir),
    platform: context.platform,
    media: kernel.mediaPlatformFor(context),
    caller: kernel.caller(context),
    mediaContext: kernel.mediaContextOf(context, randomUUID()),
    scopeHash,
    policyScope,
    source: {
      platformVersionId: link.platformVersionId,
      sha256: link.sha256,
      byteSize: link.byteSize,
      contentType: link.contentType,
    },
    link,
  }
}
