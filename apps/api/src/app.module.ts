import { Module } from '@nestjs/common'
import { AppController } from './app.controller.js'
import { IdentityController } from './identity.controller.js'
import { IdentityService } from './identity.service.js'

@Module({
  controllers: [AppController, IdentityController],
  providers: [IdentityService],
})
export class AppModule {}
