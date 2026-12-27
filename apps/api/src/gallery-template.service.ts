import { bundleSource } from './templates/version-storage.js'
import { BundleService } from './bundle.service.js'
import { publishedTemplate } from './gallery/bundle.js'
import { recordOf } from './gallery/policy-common.js'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { GalleryDatabaseService } from './gallery-database.service.js'
import {
  galleryScopeOf,
  galleryAudit,
  parseGalleryInput,
  withGalleryScope,
  type GalleryContext,
  type GalleryRequestRoute,
  type GalleryScopeDeps,
} from './gallery-scope.js'
import { GalleryError } from './gallery/errors.js'
import { frozenFromVersion, snapshotForVersion } from './gallery/presentations.js'
import {
  parseCreateTemplateBody,
  parseListTemplatesQuery,
  parseReadTemplateQuery,
  parseRetireTemplateBody,
  parseUpdateTemplateBody,
} from './gallery/policy-template.js'
import { resolveTemplateSnapshot } from './gallery/template-binding.js'
import type { StyleTemplateFrozen, StyleTemplateView } from './gallery/types.js'
import { templateView } from './gallery/views.js'
import { TemplateDatabaseService } from './template-database.service.js'
import type { TemplateStoreScope, TemplateStore } from './template-store.js'
import { TemplateError } from './templates/errors.js'
import type { TemplateSummary, TemplateVersion } from './templates/types.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

function templateScopeOf(context: GalleryContext): TemplateStoreScope {
  return {
    workspaceId: context.workspaceId,
    ownerNamespace: context.ownerNamespace,
    workbench: 'cy',
  }
}

function frozenOf(version: TemplateVersion): StyleTemplateFrozen {
  const snapshot = snapshotForVersion(version)
  if (!snapshot) throw new GalleryError('TEMPLATE_PRESENTATION_INVALID')
  return frozenFromVersion(version, snapshot)
}

@Injectable()
export class GalleryTemplateService {
  private readonly guard = new AccessGuard()
  private readonly deps: GalleryScopeDeps

  constructor(
    @Inject(WorkbenchAccessService) workbench: WorkbenchAccessService,
    @Inject(BundleService) private readonly bundles: BundleService,
    @Inject(GalleryDatabaseService) private readonly database: GalleryDatabaseService,
    @Inject(TemplateDatabaseService) private readonly templates: TemplateDatabaseService,
  ) {
    this.deps = { workbench, guard: this.guard }
  }

  private async templateInput(route: GalleryRequestRoute, body: unknown) {
    const data = recordOf(body)
    if (!data || !Object.hasOwn(data, 'bundleId')) return { parsed: parseCreateTemplateBody(body) }
    const id = data.bundleId
    if (Object.keys(data).length !== 1 || typeof id !== 'string' || !/^bnd_[a-f0-9-]{36}$/u.test(id))
      throw new GalleryError('INVALID_GALLERY_INPUT')
    const result = await this.bundles.read(route, { id, range: undefined })
    return { parsed: publishedTemplate(result.body, id), id }
  }

  async createTemplate(route: GalleryRequestRoute, body: unknown): Promise<AccessResult> {
    const action = 'gallery_create_template'
    return withGalleryScope(this.deps, route, action, true, async (scope) => {
      const { parsed, id } = await this.templateInput(route, body)
      const input = parseGalleryInput(this.guard, parsed, scope, action)
      const now = new Date()
      const galleryStore = await this.database.store()
      const snapshot = await resolveTemplateSnapshot(galleryStore, galleryScopeOf(scope), input.source, now)
      const store = await this.templates.store()
      const version = await store.create({
        scope: templateScopeOf(scope),
        kind: 'editing-style',
        name: input.name,
        [bundleSource]: id,
        snapshot,
        createdByUserId: scope.userId,
      })
      const frozen = frozenOf(version)
      galleryAudit(this.guard, scope, action, {
        templateId: version.templateId,
        version: version.version,
      })
      return {
        status: 201,
        body: { status: 'ok', template: templateView(frozen, 'active', version.version) },
      }
    })
  }

  async listTemplates(route: GalleryRequestRoute, query: unknown): Promise<AccessResult> {
    const action = 'gallery_list_templates'
    return withGalleryScope(this.deps, route, action, false, async (scope) => {
      const input = parseGalleryInput(this.guard, parseListTemplatesQuery(query), scope, action)
      const store = await this.templates.store()
      const summaries = await store.list({
        scope: templateScopeOf(scope),
        kind: 'editing-style',
        includeRetired: input.includeRetired,
      })
      const templates: StyleTemplateView[] = []
      for (const summary of summaries) {
        const version = await store.read({
          scope: templateScopeOf(scope),
          kind: 'editing-style',
          templateId: summary.templateId,
          version: summary.latestVersion,
          purpose: 'historical',
        })
        const snapshot = snapshotForVersion(version)
        if (!snapshot) continue
        templates.push(
          templateView(frozenFromVersion(version, snapshot), summary.status, summary.latestVersion),
        )
      }
      return { status: 200, body: { status: 'ok', templates } }
    })
  }

  async readTemplate(route: GalleryRequestRoute, templateId: string, query: unknown): Promise<AccessResult> {
    const action = 'gallery_read_template'
    return withGalleryScope(this.deps, route, action, false, async (scope) => {
      const input = parseGalleryInput(this.guard, parseReadTemplateQuery(query), scope, action)
      const store = await this.templates.store()
      const summary = await this.summaryOf(store, scope, templateId)
      const version = await store.read({
        scope: templateScopeOf(scope),
        kind: 'editing-style',
        templateId,
        version: input.version ?? summary.latestVersion,
        purpose: input.purpose,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          template: templateView(frozenOf(version), summary.status, summary.latestVersion),
        },
      }
    })
  }

  async updateTemplate(route: GalleryRequestRoute, templateId: string, body: unknown): Promise<AccessResult> {
    const action = 'gallery_update_template'
    return withGalleryScope(this.deps, route, action, true, async (scope) => {
      const input = parseGalleryInput(this.guard, parseUpdateTemplateBody(body), scope, action)
      const now = new Date()
      const galleryStore = await this.database.store()
      const snapshot = await resolveTemplateSnapshot(galleryStore, galleryScopeOf(scope), input.source, now)
      const store = await this.templates.store()
      const version = await store.update({
        scope: templateScopeOf(scope),
        kind: 'editing-style',
        templateId,
        expectedVersion: input.expectedVersion,
        snapshot,
        createdByUserId: scope.userId,
      })
      const frozen = frozenOf(version)
      galleryAudit(this.guard, scope, action, { templateId, version: version.version })
      return {
        status: 200,
        body: { status: 'ok', template: templateView(frozen, 'active', version.version) },
      }
    })
  }

  async retireTemplate(route: GalleryRequestRoute, templateId: string, body: unknown): Promise<AccessResult> {
    const action = 'gallery_retire_template'
    return withGalleryScope(this.deps, route, action, true, async (scope) => {
      const input = parseGalleryInput(this.guard, parseRetireTemplateBody(body), scope, action)
      const store = await this.templates.store()
      const summary = await store.retire({
        scope: templateScopeOf(scope),
        kind: 'editing-style',
        templateId,
        expectedVersion: input.expectedVersion,
      })
      const version = await store.read({
        scope: templateScopeOf(scope),
        kind: 'editing-style',
        templateId,
        version: summary.latestVersion,
        purpose: 'historical',
      })
      galleryAudit(this.guard, scope, action, {
        templateId,
        version: summary.latestVersion,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          template: templateView(frozenOf(version), summary.status, summary.latestVersion),
        },
      }
    })
  }

  private async summaryOf(
    store: TemplateStore,
    context: GalleryContext,
    templateId: string,
  ): Promise<TemplateSummary> {
    const summaries = await store.list({
      scope: templateScopeOf(context),
      kind: 'editing-style',
      includeRetired: true,
    })
    const summary = summaries.find((entry) => entry.templateId === templateId)
    if (!summary) throw new TemplateError('TEMPLATE_NOT_FOUND', 'template not found')
    return summary
  }
}
