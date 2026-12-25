import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { isIdentifier } from './access-policy.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { AssetKernel } from './asset-kernel.js'
import { IdentityService } from './identity.service.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import { createRemakeFrame, runtimeFrameSyncHooks, syncFrame } from './remake-frame.js'
import { importRemakeReference } from './remake-import.js'
import { remakeFrameOutputVerifier } from './remake-output.js'
import { createRemakeRuntime, type RemakeRuntime } from './remake-runtime.js'
import { frameView, referenceView, scopeOf } from './remake-views.js'
import { TaskService, type TaskRoute } from './task.service.js'

export type RemakeRoute = TaskRoute

@Injectable()
export class RemakeService {
  private readonly runtime: RemakeRuntime

  constructor(
    @Inject(IdentityService) identity: IdentityService,
    @Inject(AccessDatabaseService) accessDatabase: AccessDatabaseService,
    @Inject(AssetDatabaseService) assetDatabase: AssetDatabaseService,
    @Inject(RemakeDatabaseService) database: RemakeDatabaseService,
    @Inject(TaskService) tasks: TaskService,
  ) {
    const kernel = new AssetKernel(identity, accessDatabase, assetDatabase)
    this.runtime = createRemakeRuntime({ identity, database, tasks, kernel })
  }

  importReference(route: RemakeRoute, body: unknown): Promise<AccessResult> {
    return importRemakeReference(this.runtime, route, body)
  }

  async listReferences(route: RemakeRoute): Promise<AccessResult> {
    const action = 'list_remake_references'
    const context = await this.runtime.contextOf(route, action, false)
    const store = await this.runtime.database.store()
    const references = await store.listReferences(scopeOf(context))
    return {
      status: 200,
      body: { status: 'ok', references: references.map(referenceView) },
    }
  }

  async getReference(route: RemakeRoute, referenceId: string): Promise<AccessResult> {
    const action = 'get_remake_reference'
    const context = await this.runtime.contextOf(route, action, false)
    const store = await this.runtime.database.store()
    const reference = await this.runtime.requireReference(store, context, referenceId, action)
    return { status: 200, body: { status: 'ok', reference: referenceView(reference) } }
  }

  createFrame(route: RemakeRoute, referenceId: string, body: unknown): Promise<AccessResult> {
    return createRemakeFrame(this.runtime, route, referenceId, body)
  }

  async listFrames(route: RemakeRoute, referenceId: string): Promise<AccessResult> {
    const action = 'list_remake_frames'
    const context = await this.runtime.contextOf(route, action, false)
    const store = await this.runtime.database.store()
    const reference = await this.runtime.requireReference(store, context, referenceId, action)
    const frames = await store.listFrames(scopeOf(context), reference.id)
    return { status: 200, body: { status: 'ok', frames: frames.map(frameView) } }
  }

  async getFrame(route: RemakeRoute, referenceId: string, frameId: string): Promise<AccessResult> {
    const action = 'get_remake_frame'
    const context = await this.runtime.contextOf(route, action, false)
    const store = await this.runtime.database.store()
    const reference = await this.runtime.requireReference(store, context, referenceId, action)
    const frame = isIdentifier(frameId)
      ? await store.findFrame(scopeOf(context), reference.id, frameId)
      : null
    if (!frame) {
      this.runtime.fail(
        action,
        context,
        { referenceId: reference.id, frameId },
        {
          code: 'REMAKE_FRAME_NOT_FOUND',
          message: '取帧记录不存在或无权访问',
          status: 404,
          reason: 'frame_not_found',
        },
      )
    }
    return { status: 200, body: { status: 'ok', frame: frameView(frame) } }
  }

  async reconcileFrame(route: RemakeRoute, referenceId: string, frameId: string): Promise<AccessResult> {
    const action = 'reconcile_remake_frame'
    const context = await this.runtime.contextOf(route, action, true)
    const store = await this.runtime.database.store()
    const reference = await this.runtime.requireReference(store, context, referenceId, action)
    const frame = isIdentifier(frameId)
      ? await store.findFrame(scopeOf(context), reference.id, frameId)
      : null
    if (!frame) {
      this.runtime.fail(
        action,
        context,
        { referenceId: reference.id, frameId },
        {
          code: 'REMAKE_FRAME_NOT_FOUND',
          message: '取帧记录不存在或无权访问',
          status: 404,
          reason: 'frame_not_found',
        },
      )
    }
    if (frame.status !== 'pending') {
      return { status: 200, body: { status: 'ok', frame: frameView(frame) } }
    }
    const probe = this.runtime.lockedProbe(action, context, reference)
    const reconciled = await this.runtime.tasks.reconcileTask(route, frame.taskId, {
      verifyOutput: remakeFrameOutputVerifier({
        context,
        reference,
        probe,
        frame,
      }),
    })
    const snapshot = this.runtime.taskSnapshot(reconciled, 200, action, context)
    const synced = await syncFrame(runtimeFrameSyncHooks(this.runtime, action, context), {
      action,
      context,
      scope: scopeOf(context),
      store,
      reference,
      probe,
      frame,
      snapshot,
    })
    return { status: 200, body: { status: 'ok', frame: frameView(synced) } }
  }
}
