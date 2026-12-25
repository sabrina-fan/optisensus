import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import {
  parseAppearanceCopyBody,
  parseReferenceAttachBody,
  parseReferenceCompleteBody,
  parseReferenceReadGrantBody,
  parseReferenceRemoveBody,
  parseReferenceRole,
  parseReferenceUploadCreateBody,
  parseWardrobeExtractBody,
} from './jm/reference-input.js'
import { copyAppearance as copyAppearanceOp } from './jm/appearance-copy.ops.js'
import { parseJm } from './jm/values.js'
import {
  attachReference as attachReferenceOp,
  completeReferenceUpload as completeReferenceUploadOp,
  createReferenceUpload as createReferenceUploadOp,
  issueReferenceReadGrant as issueReferenceReadGrantOp,
  readReferences as readReferencesOp,
  reconfirmReferences as reconfirmReferencesOp,
  removeReference as removeReferenceOp,
} from './jm/reference.ops.js'
import { taskView } from './jm/views.js'
import {
  extractWardrobe as extractWardrobeOp,
  issueWardrobeReadGrant as issueWardrobeReadGrantOp,
} from './jm/wardrobe.ops.js'

@Injectable()
export class JmReferenceService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async readReferences(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_references', false, async (context, deps) => {
      const state = await readReferencesOp(deps, context, taskId)
      return { status: 200, body: { status: 'ok', ...state } }
    })
  }

  async createReferenceUpload(
    route: JmProjectRoute,
    taskId: string,
    roleRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'create_jm_reference_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const role = parseReferenceRole(roleRaw)
      const input = parseJm(parseReferenceUploadCreateBody(role, body))
      const upload = await createReferenceUploadOp(deps, context, taskId, role, input)
      this.access.audit(action, context, {
        taskId,
        role,
        uploadId: upload.uploadId,
        byteSize: input.byteSize,
        contentType: input.contentType,
      })
      return { status: 201, body: { status: 'ok', upload } }
    })
  }

  async completeReferenceUpload(
    route: JmProjectRoute,
    taskId: string,
    roleRaw: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'complete_jm_reference_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const role = parseReferenceRole(roleRaw)
      const input = parseJm(parseReferenceCompleteBody(body))
      const outcome = await completeReferenceUploadOp(deps, context, taskId, role, uploadId, input)
      this.access.audit(action, context, {
        taskId,
        role,
        uploadId,
        taskVersion: outcome.task_version as number | undefined,
        changed: outcome.changed,
        replaced: outcome.replaced,
      })
      return { status: 200, body: { status: 'ok', ...outcome } }
    })
  }

  async attachReference(
    route: JmProjectRoute,
    taskId: string,
    roleRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'attach_jm_reference'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const role = parseReferenceRole(roleRaw)
      const input = parseJm(parseReferenceAttachBody(body))
      const outcome = await attachReferenceOp(deps, context, taskId, role, input)
      this.access.audit(action, context, {
        taskId,
        role,
        platformVersionId: input.platformVersionId,
        taskVersion: outcome.task_version as number | undefined,
        changed: outcome.changed,
        replaced: outcome.replaced,
      })
      return { status: 200, body: { status: 'ok', ...outcome } }
    })
  }

  async removeReference(
    route: JmProjectRoute,
    taskId: string,
    roleRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'remove_jm_reference'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const role = parseReferenceRole(roleRaw)
      const input = parseJm(parseReferenceRemoveBody(body))
      const outcome = await removeReferenceOp(deps, context, taskId, role, input)
      this.access.audit(action, context, {
        taskId,
        role,
        taskVersion: outcome.task_version as number | undefined,
        stale: outcome.stale_segment_indexes,
      })
      return { status: 200, body: { status: 'ok', ...outcome } }
    })
  }

  async reconfirmReferences(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'reconfirm_jm_references'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseReferenceRemoveBody(body))
      const outcome = await reconfirmReferencesOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        taskVersion: outcome.task_version as number | undefined,
        changed: outcome.changed,
        confirmedSegments: outcome.confirmed_segment_indexes,
      })
      return { status: 200, body: { status: 'ok', ...outcome } }
    })
  }

  async issueReferenceReadGrant(
    route: JmProjectRoute,
    taskId: string,
    roleRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_reference_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const role = parseReferenceRole(roleRaw)
      const input = parseJm(parseReferenceReadGrantBody(body))
      const grant = await issueReferenceReadGrantOp(deps, context, taskId, role, input.purpose)
      this.access.audit(action, context, { taskId, role, purpose: input.purpose, versionId: grant.versionId })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }

  async extractWardrobe(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'extract_jm_wardrobe'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseWardrobeExtractBody(body))
      const outcome = await extractWardrobeOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        taskVersion: outcome.task_version as number | undefined,
        cacheHit: outcome.cache_hit,
        extractionId: (outcome.extraction as Record<string, unknown> | null)?.id ?? null,
        usedSegments: outcome.used_segment_indexes,
      })
      return { status: 200, body: { status: 'ok', ...outcome } }
    })
  }

  async issueWardrobeReadGrant(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'issue_jm_wardrobe_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const input = parseJm(parseReferenceReadGrantBody(body))
      const grant = await issueWardrobeReadGrantOp(deps, context, taskId, input.purpose)
      this.access.audit(action, context, { taskId, purpose: input.purpose, versionId: grant.versionId })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }

  async copyAppearance(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'copy_jm_appearance'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseAppearanceCopyBody(body))
      const task = await copyAppearanceOp(deps, context, taskId, input)
      const media = await deps.store.taskMediaFor(task.id, context.scope)
      this.access.audit(action, context, {
        taskId,
        copyTaskId: task.id,
        segmentOutfits: input.segmentOutfits.map((entry) => entry.index),
      })
      return { status: 201, body: { status: 'ok', task: taskView(task, media) } }
    })
  }
}
