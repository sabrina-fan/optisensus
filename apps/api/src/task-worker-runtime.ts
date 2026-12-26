import { Inject, Injectable } from '@nestjs/common'
import { FrameStudioService } from './frame-studio.service.js'
import { IdentityService } from './identity.service.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import type { TaskLeaseFence, TaskRecord, TaskScope } from './task-records.js'
import type { TaskRuntime } from './task-service-shared.js'
import { TaskMediaGateway } from './task-media.gateway.js'
import {
  afterWorkerReconcile,
  loadWorkerRemakeContext,
  workerVerifyOutput,
  type WorkerRemakeContext,
} from './task-worker-media.js'
import type { TaskStore } from './task-store.js'

@Injectable()
export class WorkerTaskRuntimeFactory {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
    @Inject(FrameStudioService) private readonly studio: FrameStudioService,
    @Inject(RemakeDatabaseService) private readonly remake: RemakeDatabaseService,
  ) {}

  private platformAssets(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  loadRemake(task: TaskRecord): Promise<WorkerRemakeContext | null> {
    return loadWorkerRemakeContext(this.remake, task, this.platformAssets())
  }

  afterReconcile(
    runtime: TaskRuntime,
    task: TaskRecord,
    remake: WorkerRemakeContext | null,
    workerId: string,
  ): Promise<void> {
    return afterWorkerReconcile({ runtime, studio: this.studio, remake, task, workerId })
  }

  runtimeOf(
    store: TaskStore,
    scope: TaskScope,
    remake: WorkerRemakeContext | null,
    lease?: TaskLeaseFence,
  ): TaskRuntime {
    return {
      store,
      scope,
      ...(lease === undefined ? {} : { lease }),
      gateway: new TaskMediaGateway(this.identity, this.observability),
      verifyOutput: workerVerifyOutput(this.studio, remake),
    }
  }
}
