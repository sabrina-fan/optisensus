import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { GalleryDatabaseService } from './gallery-database.service.js'
import { entryMediaSvg } from './gallery/media.js'
import { GalleryError } from './gallery/errors.js'
import { parseCreateEntryBody, parseEntryListQuery, parseMediaField } from './gallery/policy-entry.js'
import {
  parseCreateHistoryClipBody,
  parseCreateTaskBody,
  parseListHistoryQuery,
  parseTaskListQuery,
} from './gallery/policy-task.js'
import { resolveTaskBindings } from './gallery/task-bindings.js'
import { freezeTaskTemplate } from './gallery/template-binding.js'
import type {
  GalleryBindingSnapshot,
  GalleryEntryRecord,
  GalleryEntryView,
  GalleryProjectScope,
  GalleryTaskItemRecord,
  GalleryTaskRecord,
} from './gallery/types.js'
import { clipView, entryView, taskView } from './gallery/views.js'
import {
  galleryAudit,
  galleryScopeOf,
  parseGalleryInput,
  withGalleryProjectScope,
  withGalleryScope,
  type GalleryProjectContext,
  type GalleryProjectRequestRoute,
  type GalleryRequestRoute,
  type GalleryScopeDeps,
} from './gallery-scope.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

function projectScopeOf(context: GalleryProjectContext): GalleryProjectScope {
  return { ...galleryScopeOf(context), projectId: context.projectId }
}

function sourceIdOf(binding: GalleryBindingSnapshot): string | null {
  if (binding.kind === 'none') return null
  return binding.kind === 'history-footage' ? binding.clipId : binding.entryId
}

function filterEntries(
  entries: readonly GalleryEntryRecord[],
  options: { mode: 'all' | 'reference' | 'style'; library: string | null },
  now: Date,
): GalleryEntryView[] {
  return entries
    .filter((entry) => options.library === null || entry.library === options.library)
    .map((entry) => entryView(entry, now))
    .filter((view) => {
      if (options.mode === 'reference') return view.referenceAllowed
      if (options.mode === 'style') return view.styleBindable
      return true
    })
}

@Injectable()
export class GalleryService {
  private readonly guard = new AccessGuard()
  private readonly deps: GalleryScopeDeps

  constructor(
    @Inject(WorkbenchAccessService) workbench: WorkbenchAccessService,
    @Inject(GalleryDatabaseService) private readonly database: GalleryDatabaseService,
    @Inject(TemplateDatabaseService) private readonly templates: TemplateDatabaseService,
  ) {
    this.deps = { workbench, guard: this.guard }
  }

  async createEntry(route: GalleryRequestRoute, body: unknown): Promise<AccessResult> {
    const action = 'gallery_create_entry'
    return withGalleryScope(this.deps, route, action, true, async (scope) => {
      const input = parseGalleryInput(this.guard, parseCreateEntryBody(body), scope, action)
      const store = await this.database.store()
      const now = new Date()
      const entry = await store.createEntry({
        scope: galleryScopeOf(scope),
        ...input,
        createdByUserId: scope.userId,
        now: now.toISOString(),
      })
      galleryAudit(this.guard, scope, action, { entryId: entry.entryKey })
      return { status: 201, body: { status: 'ok', entry: entryView(entry, now) } }
    })
  }

  async listEntries(route: GalleryRequestRoute, query: unknown): Promise<AccessResult> {
    const action = 'gallery_list_entries'
    return withGalleryScope(this.deps, route, action, false, async (scope) => {
      const input = parseGalleryInput(this.guard, parseEntryListQuery(query), scope, action)
      const store = await this.database.store()
      const entries = await store.listEntries(galleryScopeOf(scope))
      const views = filterEntries(entries, input, new Date())
      return { status: 200, body: { status: 'ok', entries: views } }
    })
  }

  async readEntry(route: GalleryRequestRoute, entryKey: string): Promise<AccessResult> {
    const action = 'gallery_read_entry'
    return withGalleryScope(this.deps, route, action, false, async (scope) => {
      const store = await this.database.store()
      const entry = await store.entryByKey(galleryScopeOf(scope), entryKey)
      if (!entry) throw new GalleryError('GALLERY_ENTRY_NOT_FOUND')
      return { status: 200, body: { status: 'ok', entry: entryView(entry, new Date()) } }
    })
  }

  async entryMedia(route: GalleryRequestRoute, entryKey: string, field: string): Promise<AccessResult> {
    const action = 'gallery_read_media'
    return withGalleryScope(this.deps, route, action, false, async (scope) => {
      const parsedField = parseMediaField(field)
      const store = await this.database.store()
      const entry = await store.entryByKey(galleryScopeOf(scope), entryKey)
      if (!entry || parsedField === undefined) throw new GalleryError('GALLERY_MEDIA_NOT_FOUND')
      if (parsedField === 'preview' && entry.previewSource === null) {
        throw new GalleryError('GALLERY_MEDIA_NOT_FOUND')
      }
      const svg = entryMediaSvg(entry, parsedField, new Date())
      return {
        status: 200,
        body: svg,
        contentType: 'image/svg+xml; charset=utf-8',
        headers: { 'X-Content-Type-Options': 'nosniff' },
      }
    })
  }

  async createClip(route: GalleryProjectRequestRoute, body: unknown): Promise<AccessResult> {
    const action = 'gallery_create_clip'
    return withGalleryProjectScope(this.deps, route, action, true, async (scope) => {
      const input = parseGalleryInput(this.guard, parseCreateHistoryClipBody(body), scope, action)
      const store = await this.database.store()
      const now = new Date()
      const clip = await store.createClip({
        id: `hst_${randomUUID()}`,
        scope: projectScopeOf(scope),
        ...input,
        createdByUserId: scope.userId,
        now: now.toISOString(),
      })
      galleryAudit(this.guard, scope, action, { clipId: clip.id, version: clip.version })
      return { status: 201, body: { status: 'ok', clip: clipView(clip, now) } }
    })
  }

  async listClips(route: GalleryProjectRequestRoute, query: unknown): Promise<AccessResult> {
    const action = 'gallery_list_clips'
    return withGalleryProjectScope(this.deps, route, action, false, async (scope) => {
      parseGalleryInput(this.guard, parseListHistoryQuery(query), scope, action)
      const store = await this.database.store()
      const clips = await store.listClips(projectScopeOf(scope))
      const now = new Date()
      return {
        status: 200,
        body: { status: 'ok', clips: clips.map((clip) => clipView(clip, now)) },
      }
    })
  }

  async setClipStatus(
    route: GalleryProjectRequestRoute,
    clipId: string,
    status: 'ready' | 'deleted',
  ): Promise<AccessResult> {
    const action = status === 'deleted' ? 'gallery_delete_clip' : 'gallery_restore_clip'
    return withGalleryProjectScope(this.deps, route, action, true, async (scope) => {
      const store = await this.database.store()
      const now = new Date()
      const clip = await store.setClipStatus({
        scope: projectScopeOf(scope),
        clipId,
        status,
        now: now.toISOString(),
      })
      galleryAudit(this.guard, scope, action, { clipId, status })
      return { status: 200, body: { status: 'ok', clip: clipView(clip, now) } }
    })
  }

  async createTask(route: GalleryProjectRequestRoute, body: unknown): Promise<AccessResult> {
    const action = 'gallery_create_task'
    return withGalleryProjectScope(this.deps, route, action, true, async (scope) => {
      const input = parseGalleryInput(this.guard, parseCreateTaskBody(body), scope, action)
      const store = await this.database.store()
      const templateStore = await this.templates.store()
      const now = new Date()
      const frozen = await freezeTaskTemplate(templateStore, scope, input, now)
      const resolved = await resolveTaskBindings(store, projectScopeOf(scope), input.items, now)
      const task = buildTask(scope, input, frozen, now.toISOString())
      const items = buildTaskItems(scope, task, resolved, now.toISOString())
      await store.createTask({ scope: projectScopeOf(scope), task, items })
      galleryAudit(this.guard, scope, action, {
        taskId: task.id,
        templateId: frozen.templateId,
        templateVersion: frozen.version,
      })
      return { status: 201, body: { status: 'ok', task: taskView(task, items) } }
    })
  }

  async listTasks(route: GalleryProjectRequestRoute, query: unknown): Promise<AccessResult> {
    const action = 'gallery_list_tasks'
    return withGalleryProjectScope(this.deps, route, action, false, async (scope) => {
      parseGalleryInput(this.guard, parseTaskListQuery(query), scope, action)
      const store = await this.database.store()
      const tasks = await store.listTasks(projectScopeOf(scope))
      return {
        status: 200,
        body: {
          status: 'ok',
          tasks: tasks.map((task) => ({
            taskId: task.id,
            projectId: task.projectId,
            title: task.title,
            templateId: task.templateId,
            templateVersion: task.templateVersion,
            templateName: task.templateFrozen.name,
            createdAt: task.createdAt,
          })),
        },
      }
    })
  }

  async readTask(route: GalleryProjectRequestRoute, taskId: string): Promise<AccessResult> {
    const action = 'gallery_read_task'
    return withGalleryProjectScope(this.deps, route, action, false, async (scope) => {
      const store = await this.database.store()
      const found = await store.taskById(projectScopeOf(scope), taskId)
      if (!found) throw new GalleryError('GALLERY_TASK_NOT_FOUND')
      return { status: 200, body: { status: 'ok', task: taskView(found.task, found.items) } }
    })
  }
}

function buildTask(
  scope: GalleryProjectContext,
  input: { title: string },
  frozen: GalleryTaskRecord['templateFrozen'],
  createdAt: string,
): GalleryTaskRecord {
  return {
    id: `gts_${randomUUID()}`,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    projectId: scope.projectId,
    title: input.title,
    templateId: frozen.templateId,
    templateVersion: frozen.version,
    templateSnapshotHash: frozen.snapshotHash,
    templateFrozen: frozen,
    createdByUserId: scope.userId,
    createdAt,
  }
}

function buildTaskItems(
  scope: GalleryProjectContext,
  task: GalleryTaskRecord,
  resolved: readonly {
    itemKey: string
    label: string
    binding: GalleryBindingSnapshot
  }[],
  createdAt: string,
): GalleryTaskItemRecord[] {
  return resolved.map((item, position) => ({
    id: `gti_${randomUUID()}`,
    taskId: task.id,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    projectId: scope.projectId,
    position,
    itemKey: item.itemKey,
    label: item.label,
    bindingKind: item.binding.kind,
    sourceId: sourceIdOf(item.binding),
    binding: item.binding,
    createdAt,
  }))
}
