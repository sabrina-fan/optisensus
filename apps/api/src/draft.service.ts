import { Inject, Injectable } from '@nestjs/common'
import { AccessDatabaseService } from './access-database.service.js'
import type { AccessResult } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { AssetKernel } from './asset-kernel.js'
import type { AssetRoute } from './asset-views.js'
import { publishDraft, requestDraftRender } from './draft-action.ops.js'
import { issueDraftGrant } from './draft-grant.ops.js'
import { getDraft, listDrafts } from './draft-read.ops.js'
import { createDraft, reauthorizeDraft, reconcileDraft, saveDraftVersion } from './draft-save.ops.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class DraftService {
  private readonly kernel: AssetKernel

  constructor(
    @Inject(IdentityService) identity: IdentityService,
    @Inject(AccessDatabaseService) accessDatabase: AccessDatabaseService,
    @Inject(AssetDatabaseService) assetsDatabase: AssetDatabaseService,
  ) {
    this.kernel = new AssetKernel(identity, accessDatabase, assetsDatabase)
  }

  listDrafts(route: AssetRoute): Promise<AccessResult> {
    return listDrafts(this.kernel, route)
  }

  getDraft(route: AssetRoute, draftId: string): Promise<AccessResult> {
    return getDraft(this.kernel, route, draftId)
  }

  createDraft(route: AssetRoute, body: unknown): Promise<AccessResult> {
    return createDraft(this.kernel, route, body)
  }

  saveVersion(route: AssetRoute, draftId: string, body: unknown): Promise<AccessResult> {
    return saveDraftVersion(this.kernel, route, draftId, body)
  }

  reconcile(route: AssetRoute, draftId: string): Promise<AccessResult> {
    return reconcileDraft(this.kernel, route, draftId)
  }

  reauthorize(route: AssetRoute, draftId: string): Promise<AccessResult> {
    return reauthorizeDraft(this.kernel, route, draftId)
  }

  publish(route: AssetRoute, draftId: string): Promise<AccessResult> {
    return publishDraft(this.kernel, route, draftId)
  }

  render(route: AssetRoute, draftId: string, body: unknown): Promise<AccessResult> {
    return requestDraftRender(this.kernel, route, draftId, body)
  }

  playbackGrant(route: AssetRoute, draftId: string, body: unknown): Promise<AccessResult> {
    return issueDraftGrant(this.kernel, route, draftId, body, 'preview')
  }

  downloadGrant(route: AssetRoute, draftId: string, body: unknown): Promise<AccessResult> {
    return issueDraftGrant(this.kernel, route, draftId, body, 'transfer')
  }
}
