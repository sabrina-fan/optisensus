import { Module } from '@nestjs/common'
import { AccessController } from './access.controller.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessService } from './access-service.js'
import { AssetController } from './asset.controller.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { AssetService } from './asset.service.js'
import { AppController } from './app.controller.js'
import { CanvasController } from './canvas-http.controller.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { CanvasService } from './canvas-http.service.js'
import { DeliveryController } from './delivery.controller.js'
import { DeliveryDatabaseService } from './delivery-database.service.js'
import { DeliveryService } from './delivery.service.js'
import { ExtensionsController } from './extensions/extensions.controller.js'
import { ExtensionsService } from './extensions/extensions.service.js'
import { IdentityController } from './identity.controller.js'
import { IdentityService } from './identity.service.js'
import { InvitationService } from './invitation.service.js'
import { TemplateController } from './template.controller.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { TemplateService } from './template.service.js'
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
    DeliveryController,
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
    DeliveryDatabaseService,
    DeliveryService,
  ],
})
export class AppModule {}
