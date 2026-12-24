import { Module } from '@nestjs/common'
import { AccessController } from './access.controller.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessService } from './access-service.js'
import { AppController } from './app.controller.js'
import { IdentityController } from './identity.controller.js'
import { IdentityService } from './identity.service.js'
import { InvitationService } from './invitation.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

@Module({
  controllers: [AppController, IdentityController, AccessController],
  providers: [
    IdentityService,
    AccessDatabaseService,
    AccessService,
    InvitationService,
    WorkbenchAccessService,
  ],
})
export class AppModule {}
