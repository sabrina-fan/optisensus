import { Module } from '@nestjs/common'
import { AccessController } from './access.controller.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessService } from './access-service.js'
import { AssetController } from './asset.controller.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { AssetService } from './asset.service.js'
import { AppController } from './app.controller.js'
import { BookAssetGateway } from './book-asset-gateway.js'
import { BookDatabaseService } from './book-database.service.js'
import { BookController } from './book-http.controller.js'
import { BookService } from './book-http.service.js'
import { CanvasController } from './canvas-http.controller.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { CanvasService } from './canvas-http.service.js'
import { DeliveryController } from './delivery.controller.js'
import { DeliveryDatabaseService } from './delivery-database.service.js'
import { DeliveryService } from './delivery.service.js'
import { ExecutorController } from './executor.controller.js'
import { ExecutorDatabaseService } from './executor-database.service.js'
import { ExecutorService } from './executor.service.js'
import { ExtensionsController } from './extensions/extensions.controller.js'
import { ExtensionsService } from './extensions/extensions.service.js'
import { IdentityController } from './identity.controller.js'
import { IdentityService } from './identity.service.js'
import { ImportsController } from './imports.controller.js'
import { ImportsDatabaseService } from './imports-database.service.js'
import { ImportsService } from './imports.service.js'
import { InvitationService } from './invitation.service.js'
import { TemplateController } from './template.controller.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { TemplateService } from './template.service.js'
import { TaskController } from './task.controller.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskService } from './task.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

@Module({
  controllers: [
    AppController,
    IdentityController,
    AccessController,
    AssetController,
    ExtensionsController,
    TemplateController,
    CanvasController,
    BookController,
    ImportsController,
    DeliveryController,
    TaskController,
    ExecutorController,
  ],
  providers: [
    IdentityService,
    AccessDatabaseService,
    AccessService,
    InvitationService,
    WorkbenchAccessService,
    AssetDatabaseService,
    AssetService,
    ExtensionsService,
    TemplateDatabaseService,
    TemplateService,
    CanvasDatabaseService,
    CanvasService,
    BookDatabaseService,
    BookAssetGateway,
    BookService,
    ImportsDatabaseService,
    ImportsService,
    DeliveryDatabaseService,
    DeliveryService,
    TaskDatabaseService,
    TaskService,
    ExecutorDatabaseService,
    ExecutorService,
  ],
})
export class AppModule {}
