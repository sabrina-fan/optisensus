import {
  createExtensionRegistry,
  exampleExtensions,
  type ExtensionDefinition,
  type ExtensionQuery,
  type ExtensionRegistry,
} from '@optisensus/extensions'
import { canWriteRole, type AccessResult } from '../access-policy.ts'
import { ExtensionOutputLedger } from './outputs.ts'
import { createExtensionRuntime } from './runtime.ts'
import {
  requireWriter,
  resolveExtensionScope,
  type ExtensionScope,
  type ExtensionScopePorts,
} from './scope.ts'
import { parseExtensionQuery, parseInvokeBody, parseUpgradeBody } from './validation.ts'

export type ExtensionOperationsDeps = ExtensionScopePorts & {
  readonly registry?: ExtensionRegistry
  readonly ledger?: ExtensionOutputLedger
}

export class ExtensionOperations {
  private readonly registry: ExtensionRegistry
  private readonly ledger: ExtensionOutputLedger
  private readonly ports: ExtensionScopePorts

  constructor(deps: ExtensionOperationsDeps) {
    this.ports = { identity: deps.identity, database: deps.database, guard: deps.guard }
    this.registry = deps.registry ?? createExtensionRegistry(exampleExtensions)
    this.ledger = deps.ledger ?? new ExtensionOutputLedger()
  }

  register(definitions: ExtensionDefinition | readonly ExtensionDefinition[]): void {
    this.registry.register(definitions)
  }

  private scope(
    action: string,
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
  ): Promise<ExtensionScope> {
    return resolveExtensionScope(this.ports, { workspaceId, workbench, cookieHeader, action })
  }

  async discover(
    workspaceId: string,
    workbench: string,
    query: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const scope = await this.scope('list_extensions', workspaceId, workbench, cookieHeader)
    const extensions = this.registry.discover(scope.caller, parseExtensionQuery(query))
    return {
      status: 200,
      body: {
        status: 'ok',
        workbench: scope.entitlement.workbench,
        role: scope.membership.role,
        canWrite: canWriteRole(scope.membership.role),
        extensions,
      },
    }
  }

  async invoke(
    workspaceId: string,
    workbench: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const scope = await this.scope('invoke_extension', workspaceId, workbench, cookieHeader)
    const request = parseInvokeBody(body)
    const runtime = createExtensionRuntime({
      ownerNamespace: scope.entitlement.ownerNamespace,
      taskId: request.taskId,
      attemptId: request.attemptId,
      ledger: this.ledger,
    })
    const result = await this.registry.invoke({
      target: request.target,
      caller: scope.caller,
      input: request.input,
      context: runtime.context,
      ...(request.inputType === undefined ? {} : { inputType: request.inputType }),
      ...(request.outputType === undefined ? {} : { outputType: request.outputType }),
    })
    this.ports.guard.log('extensions.invoke', {
      outcome: 'ok',
      userId: scope.userId,
      workspaceId: scope.workspace.id,
      workbench: scope.entitlement.workbench,
      extension: `${result.extension.kind}:${result.extension.name}@${result.extension.version}`,
      taskId: runtime.taskId,
      attemptId: runtime.attemptId,
      outputId: result.outputRef.outputId,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        extension: result.extension,
        output: result.output,
        outputRef: result.outputRef,
      },
    }
  }

  async upgradeLock(
    workspaceId: string,
    workbench: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const action = 'upgrade_extension_lock'
    const scope = await this.scope(action, workspaceId, workbench, cookieHeader)
    requireWriter(this.ports.guard, scope, action)
    const request = parseUpgradeBody(body)
    const lock = this.registry.upgradeLock(request.lock, request.targetVersion)
    this.ports.guard.log('extensions.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspace.id,
      workbench: scope.entitlement.workbench,
      extension: `${lock.kind}:${lock.name}@${lock.version}`,
    })
    return { status: 200, body: { status: 'ok', lock } }
  }

  async listOutputs(
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const action = 'list_extension_outputs'
    const scope = await this.scope(action, workspaceId, workbench, cookieHeader)
    requireWriter(this.ports.guard, scope, action)
    return {
      status: 200,
      body: { status: 'ok', outputs: this.ledger.list(scope.entitlement.ownerNamespace) },
    }
  }
}

export type { ExtensionQuery }
