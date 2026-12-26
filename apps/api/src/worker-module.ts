import { Module } from '@nestjs/common'
import { AccessDatabaseService } from './access-database.service.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { DepthDatabaseService } from './depth-database.service.js'
import { FrameStudioService } from './frame-studio.service.js'
import { IdentityService } from './identity.service.js'
import { JmDatabaseService } from './jm-database.service.js'
import { ObservabilityDatabaseService } from './observability-database.service.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { OutboxWorkerService } from './outbox-worker.service.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskWorkerService } from './task-worker.service.js'
import { WorkerTaskRuntimeFactory } from './task-worker-runtime.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { WORKER_CONFIG, resolveWorkerConfig } from './worker-config.js'
import { WorkerRunner } from './worker-runner.service.js'

@Module({
  providers: [
    { provide: WORKER_CONFIG, useFactory: () => resolveWorkerConfig(process.env) },
    IdentityService,
    AccessDatabaseService,
    WorkbenchAccessService,
    ObservabilityDatabaseService,
    ObservabilityRecorder,
    AssetDatabaseService,
    TaskDatabaseService,
    RemakeDatabaseService,
    JmDatabaseService,
    DepthDatabaseService,
    FrameStudioService,
    TaskWorkerService,
    WorkerTaskRuntimeFactory,
    OutboxWorkerService,
    WorkerRunner,
  ],
})
export class WorkerModule {}
