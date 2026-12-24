import { Module } from '@nestjs/common'
import { AccessController } from './access.controller.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessService } from './access-service.js'
import { AssetController } from './asset.controller.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { AssetService } from './asset.service.js'
import { AppController } from './app.controller.js'
import { IdentityController } from './identity.controller.js'
import { IdentityService } from './identity.service.js'
import { InvitationService } from './invitation.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

@Module({
  controllers: [AppController, IdentityController, AccessController, AssetController],
  providers: [
    IdentityService,
    AccessDatabaseService,
    AccessService,
    InvitationService,
    WorkbenchAccessService,
    AssetDatabaseService,
    AssetService,
  ],
})
export class AppModule {}
