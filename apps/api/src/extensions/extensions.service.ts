import { Inject, Injectable } from '@nestjs/common'
import type { ExtensionDefinition } from '@optisensus/extensions'
import { AccessDatabaseService } from '../access-database.service.js'
import { AccessGuard } from '../access-guard.js'
import type { AccessResult } from '../access-policy.js'
import { IdentityService } from '../identity.service.js'
import { ExtensionOperations } from './operations.js'

@Injectable()
export class ExtensionsService {
  private readonly operations: ExtensionOperations

  constructor(
    @Inject(IdentityService) identity: IdentityService,
    @Inject(AccessDatabaseService) database: AccessDatabaseService,
  ) {
    this.operations = new ExtensionOperations({ identity, database, guard: new AccessGuard() })
  }

  register(definitions: ExtensionDefinition | readonly ExtensionDefinition[]): void {
    this.operations.register(definitions)
  }

  discover(
    workspaceId: string,
    workbench: string,
    query: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    return this.operations.discover(workspaceId, workbench, query, cookieHeader)
  }

  invoke(
    workspaceId: string,
    workbench: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    return this.operations.invoke(workspaceId, workbench, body, cookieHeader)
  }

  upgradeLock(
    workspaceId: string,
    workbench: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    return this.operations.upgradeLock(workspaceId, workbench, body, cookieHeader)
  }

  listOutputs(
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    return this.operations.listOutputs(workspaceId, workbench, cookieHeader)
  }
}
