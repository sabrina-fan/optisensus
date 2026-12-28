import { Inject, Injectable } from '@nestjs/common'
import { listAuthorizedWorkbenches } from './access-role-scopes.js'
import { AccessDatabaseService } from './access-database.service.js'
import type { AccessResult } from './access-policy.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class AccessService {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly database: AccessDatabaseService,
  ) {}

  async listWorkbenches(cookieHeader: string | undefined): Promise<AccessResult> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    return listAuthorizedWorkbenches(store, session.user.id)
  }
}
