import { authorizeLook } from './animation/editor-look.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AnimationDatabaseService } from './animation-database.service.js'
import { buildAnimationSnapshot, snapshotDigestOf } from './animation/snapshot.js'
import type { AnimationImageType, AnimationTemplateDocument } from './animation/types.js'
import { animationImageType } from './animation/values.js'
import { AccessError } from './access-policy.js'
import type { AssetRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { resolveAuthorizedSample } from './mp-005-sample.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { EditApprovalBindingService } from './edit-approval-binding.service.js'
import { EditApprovalDatabaseService } from './edit-approval-database.service.js'
import { EditApprovalError } from './edit-approval/errors.js'
import { flowSnapshotOf, editedRecord } from './edit-approval-http-helpers.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import { reviseFlow } from './edit-approval/flow-controls.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { EditRevisionError } from './edit-revision/errors.js'
import type { RevisionAssetSnapshot } from './edit-revision/types.js'
import type { AssetOptionView } from './edit-revision-views.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { TemplateError } from './templates/errors.js'
import type { TemplateVersion } from './templates/types.js'

export async function resolveRevisionImage(
  store: AssetStore,
  scope: EditApprovalHttpScope,
  assetId: string,
  versionId: string,
) {
  const sample = await resolveAuthorizedSample(store, scope, assetId, versionId).catch((error: unknown) => {
    if (error instanceof AccessError && error.code === 'ASSET_FORBIDDEN') {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '图片版本不存在或无权访问')
    }
    throw error
  })
  const link = await store.versionLinkByPlatformId(versionId, scope.workspaceId, scope.ownerNamespace)
  if (
    !link ||
    link.assetId !== assetId ||
    link.sha256 !== sample.digest ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(sample.mediaType)
  ) {
    throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '图片版本无效或格式不支持')
  }
  return { link, sample }
}

async function availableVersions(store: AssetStore, scope: EditApprovalHttpScope, asset: AssetRecord) {
  if (asset.status !== 'active') return []
  const { projectId, workspaceId, ownerNamespace } = scope
  if (asset.projectId === projectId) return store.versionLinksForAsset(asset.id, workspaceId, ownerNamespace)
  const ref = await store.referenceFor(projectId, asset.id, workspaceId, ownerNamespace)
  if (ref?.state !== 'active') return []
  const links = await store.versionLinksForAsset(asset.id, workspaceId, ownerNamespace)
  return links.filter((link) => link.platformVersionId === ref.platformVersionId)
}

@Injectable()
export class EditRevisionResourcesService {
  constructor(
    @Inject(EditApprovalDatabaseService) readonly approvalDb: EditApprovalDatabaseService,
    @Inject(EditApprovalBindingService) readonly approvalBinding: EditApprovalBindingService,
    @Inject(AnimationDatabaseService) readonly animations: AnimationDatabaseService,
    @Inject(AssetDatabaseService) readonly assets: AssetDatabaseService,
    @Inject(TemplateDatabaseService) readonly templates: TemplateDatabaseService,
  ) {}

  async resolveTemplate(
    scope: EditApprovalHttpScope,
    templateId: string,
    version: number,
  ): Promise<TemplateVersion> {
    const store = await this.templates.store()
    try {
      return await store.read({
        scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'cy' },
        kind: 'editing-style',
        templateId,
        version,
        purpose: 'historical',
      })
    } catch {
      throw new EditRevisionError('EDIT_REVISION_TEMPLATE_UNAVAILABLE', '所选模板版本不存在或无权访问')
    }
  }

  async ensureTemplateVersion(
    scope: EditApprovalHttpScope,
    template: TemplateVersion,
    nextTitle: string,
  ): Promise<TemplateVersion> {
    const doc = template.snapshot as AnimationTemplateDocument
    if (doc.title === nextTitle) return template
    const tplStore = await this.templates.store()
    const summaryList = await tplStore.list({
      scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'cy' },
      kind: 'editing-style',
      includeRetired: true,
    })
    const meta = summaryList.find((item) => item.templateId === template.templateId)
    if (!meta) throw new EditRevisionError('EDIT_REVISION_TEMPLATE_UNAVAILABLE', '模板不存在')
    try {
      return await tplStore.update({
        scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'cy' },
        kind: 'editing-style',
        templateId: template.templateId,
        expectedVersion: meta.latestVersion,
        snapshot: { ...doc, title: nextTitle },
        createdByUserId: scope.userId,
      })
    } catch (error) {
      if (error instanceof TemplateError && error.code === 'TEMPLATE_VERSION_CONFLICT') {
        throw new EditRevisionError('EDIT_REVISION_STALE', '模板版本已更新，请刷新后重试')
      }
      if (error instanceof TemplateError) {
        throw new EditRevisionError('EDIT_REVISION_TEMPLATE_UNAVAILABLE', '模板不存在或已停用')
      }
      throw error
    }
  }

  async checkLook(
    scope: EditApprovalHttpScope,
    look: import('./animation/types.js').AnimationLook | undefined,
  ) {
    if (!look) return
    await authorizeLook(await this.assets.store(), scope, look).catch(() => {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '工程素材已撤权或版本不可用')
    })
  }
  async resolveImageAsset(
    scope: EditApprovalHttpScope,
    target: { assetId: string; versionId: string },
  ): Promise<RevisionAssetSnapshot> {
    const store = await this.assets.store()
    const { link } = await resolveRevisionImage(store, scope, target.assetId, target.versionId)
    const contentType = animationImageType(link.contentType) as AnimationImageType | undefined
    if (!contentType) {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '替换素材仅支持 PNG 或 JPEG 图片')
    }
    return {
      assetId: target.assetId,
      versionId: link.platformVersionId,
      fileName: link.fileName,
      sha256: link.sha256,
      byteSize: link.byteSize,
      contentType,
    }
  }

  async listAvailableAssets(scope: EditApprovalHttpScope): Promise<AssetOptionView[]> {
    const store = await this.assets.store()
    const records = await store.assetsForProject(scope.projectId, scope.workspaceId, scope.ownerNamespace)
    const options: AssetOptionView[] = []
    for (const asset of records) {
      const links = await availableVersions(store, scope, asset)
      for (const link of links) {
        if (!['image/png', 'image/jpeg'].includes(link.contentType.toLowerCase())) continue
        options.push({
          assetId: asset.id,
          versionId: link.platformVersionId,
          name: asset.name,
          fileName: link.fileName,
          contentType: link.contentType,
          sha256: link.sha256,
          byteSize: link.byteSize,
          versionNumber: link.versionNumber,
        })
      }
    }
    return options
  }

  async createAnimationSnapshot(
    scope: EditApprovalHttpScope,
    template: TemplateVersion,
    draft: {
      look?: import('./animation/types.js').AnimationLook
      title: string
      output: { width: number; height: number; fps: number; frames: number }
      asset: RevisionAssetSnapshot
    },
    now: string,
  ) {
    const snapshotPayload = buildAnimationSnapshot({
      template: {
        templateId: template.templateId,
        version: template.version,
        name: template.name,
        snapshotHash: template.snapshotHash,
      },
      snapshot: template.snapshot,
      asset: {
        assetId: draft.asset.assetId,
        versionId: draft.asset.versionId,
        name: draft.asset.fileName,
        contentType: draft.asset.contentType,
        fileName: draft.asset.fileName,
        sha256: draft.asset.sha256,
        byteSize: draft.asset.byteSize,
      },
      output: draft.output,
      ...(draft.look ? { look: draft.look } : {}),
    })
    const animStore = await this.animations.store()
    const storedSnapshot = await animStore.createSnapshot({
      id: `ans_${randomUUID()}`,
      scope: editApprovalScopeOf(scope),
      snapshotDigest: snapshotDigestOf(snapshotPayload),
      snapshot: snapshotPayload,
      createdByUserId: scope.userId,
      createdAt: now,
    })
    return { snapshotPayload, storedSnapshot }
  }

  async prepareLinkedFlow(
    scope: EditApprovalHttpScope,
    flow: EditApprovalFlowRecord,
    animationSnapshotId: string,
    now: string,
  ) {
    try {
      const resolvedFlow = await this.approvalBinding.resolve(scope, {
        animationSnapshotId,
        proposalId: flow.proposalId,
      })
      const revised = reviseFlow(
        flowSnapshotOf(flow),
        { ...resolvedFlow, version: flow.version },
        scope.userId,
        now,
      )
      return {
        scope: editApprovalScopeOf(scope),
        expectedVersion: flow.version,
        record: editedRecord(flow, revised, scope.userId, now),
        event: revised.event,
      }
    } catch (error) {
      if (!(error instanceof EditApprovalError)) throw error
      if (error.code === 'EDIT_APPROVAL_VERSION_MISMATCH' || error.code === 'EDIT_APPROVAL_CONFLICT') {
        throw new EditRevisionError('EDIT_REVISION_STALE', '修订版本已过期，请刷新后重试')
      }
      if (error.code === 'EDIT_APPROVAL_NO_CHANGE') {
        throw new EditRevisionError('EDIT_REVISION_PATCH_NO_CHANGE', '新版本输入与当前版本一致，无需换版')
      }
      if (error.code === 'EDIT_APPROVAL_NOT_FOUND') {
        throw new EditRevisionError('EDIT_REVISION_FLOW_NOT_FOUND', '关联的审批流程不存在或无权访问')
      }
      throw error
    }
  }
}
