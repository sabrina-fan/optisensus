import {
  EXTENSION_PERMISSIONS,
  defineExtension,
  literal,
  number,
  object,
  oneOf,
  string,
  type ExtensionDefinition,
} from '@optisensus/extensions'
import { accessFail, type WorkbenchKind, type WorkspaceRole } from '../../src/access-policy.ts'
import {
  ExtensionOperations,
  type ExtensionDatabasePort,
  type ExtensionGuardPort,
  type ExtensionIdentityPort,
  type ExtensionScopeStore,
} from '../../src/extensions/index.ts'

export type ExtensionScopeSeed = {
  userId: string
  workspaceId: string
  workbench: WorkbenchKind
  ownerNamespace: string
  role: WorkspaceRole
}

export type ExtensionServiceFixture = {
  service: ExtensionOperations
  scopes: ExtensionScopeSeed[]
}

const silentGuard: ExtensionGuardPort = {
  deny: (_action, reason, _fields, failure) =>
    accessFail(failure.code, failure.message, failure.status ?? 403, reason),
  log: () => undefined,
}

function membershipView(scope: ExtensionScopeSeed | undefined, workspaceId: string, userId: string) {
  if (!scope) return null
  return { id: `mem_${workspaceId}_${userId}`, workspaceId, userId, role: scope.role }
}

function workspaceView(workspaceId: string, scopes: readonly ExtensionScopeSeed[]) {
  const found = scopes.find((scope) => scope.workspaceId === workspaceId)
  return found ? { id: workspaceId, name: `workspace:${workspaceId}` } : null
}

function entitlementView(scope: ExtensionScopeSeed | undefined, workspaceId: string, workbench: string) {
  if (!scope || scope.workbench !== workbench) return null
  return {
    id: `ent_${scope.ownerNamespace}`,
    workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

function fakeStore(scopes: readonly ExtensionScopeSeed[]): ExtensionScopeStore {
  return {
    membershipFor: async (workspaceId: string, userId: string) =>
      membershipView(
        scopes.find((scope) => scope.workspaceId === workspaceId && scope.userId === userId),
        workspaceId,
        userId,
      ),
    workspaceById: async (workspaceId: string) => workspaceView(workspaceId, scopes),
    entitlementFor: async (workspaceId: string, workbench: string) =>
      entitlementView(
        scopes.find((scope) => scope.workspaceId === workspaceId && scope.workbench === workbench),
        workspaceId,
        workbench,
      ),
  }
}

export function createExtensionServiceFixture(scopes: ExtensionScopeSeed[]): ExtensionServiceFixture {
  const identity: ExtensionIdentityPort = {
    requireWorkbenchSession: async (cookieHeader: string | undefined) => ({
      user: { id: cookieHeader ?? '' },
    }),
  }
  const database: ExtensionDatabasePort = { store: async () => fakeStore(scopes) }
  return {
    service: new ExtensionOperations({ identity, database, guard: silentGuard }),
    scopes,
  }
}

export function historyExporter(options: {
  version: string
  marker: string
  breaking?: boolean
}): ExtensionDefinition {
  const input = options.breaking
    ? object({ timelineId: string({ minLength: 1 }), preset: string({ minLength: 1 }) })
    : object({ timelineId: string({ minLength: 1 }) })
  return defineExtension({
    kind: 'exporter',
    name: 'exporter.history',
    version: options.version,
    featureId: 'SH-007',
    title: '历史锁定导出器',
    workbenches: ['ic', 'cy', 'jm'],
    permissions: [EXTENSION_PERMISSIONS.exportDeliver, EXTENSION_PERMISSIONS.mediaRead],
    resourceClass: 'render',
    input: { types: ['timeline'], schema: input },
    output: {
      types: ['video/mp4'],
      schema: object({ artifactId: string({ minLength: 1 }), version: string({ minLength: 1 }) }),
    },
    execute: (value) => ({
      artifactId: `artifact:${value.timelineId}`,
      version: options.marker,
    }),
  })
}

export function grayscaleEffect(version: string): ExtensionDefinition {
  return defineExtension({
    kind: 'effect',
    name: 'effect.grayscale',
    version,
    featureId: 'MP-003',
    title: '灰度特效',
    workbenches: ['ic', 'cy', 'jm'],
    permissions: [EXTENSION_PERMISSIONS.mediaRead, EXTENSION_PERMISSIONS.mediaWrite],
    resourceClass: 'render',
    input: { types: ['video'], schema: object({ videoVersionId: string({ minLength: 1 }) }) },
    output: {
      types: ['video'],
      schema: object({ videoVersionId: string({ minLength: 1 }), mode: literal('grayscale') }),
    },
    execute: (input) => ({ videoVersionId: `gray:${input.videoVersionId}`, mode: 'grayscale' }),
  })
}

export function invalidGrayscaleEffect(): ExtensionDefinition {
  return { ...grayscaleEffect('2') } as ExtensionDefinition
}

export function probeEffect(calls: { count: number }): ExtensionDefinition {
  return defineExtension({
    kind: 'effect',
    name: 'effect.probe',
    version: '1.0.0',
    featureId: 'MP-003',
    title: '执行探针',
    workbenches: ['ic', 'cy', 'jm'],
    permissions: [EXTENSION_PERMISSIONS.mediaRead, EXTENSION_PERMISSIONS.mediaWrite],
    resourceClass: 'render',
    input: {
      types: ['video'],
      schema: object({
        sourceVersionId: string({ minLength: 1 }),
        strength: number({ minimum: 0, maximum: 1 }),
      }),
    },
    output: { types: ['video'], schema: object({ frameCount: number({ integer: true }) }) },
    execute: (input) => {
      calls.count += 1
      return { frameCount: input.strength > 0 ? 2 : 0 }
    },
  })
}

export function invalidOutputEffect(calls: { count: number }): ExtensionDefinition {
  return defineExtension({
    kind: 'effect',
    name: 'effect.bad-output',
    version: '1.0.0',
    featureId: 'MP-003',
    title: '错误输出探针',
    workbenches: ['ic', 'cy', 'jm'],
    permissions: [EXTENSION_PERMISSIONS.mediaWrite],
    resourceClass: 'render',
    input: { types: ['video'], schema: object({ sourceVersionId: string({ minLength: 1 }) }) },
    output: { types: ['video'], schema: object({ frameCount: number({ integer: true }) }) },
    execute: () => {
      calls.count += 1
      return { frameCount: Number.NaN }
    },
  })
}

export function permissionEffect(permission: string): ExtensionDefinition {
  return defineExtension({
    kind: 'effect',
    name: 'effect.restricted',
    version: '1.0.0',
    featureId: 'MP-003',
    title: '受限特效',
    workbenches: ['ic'],
    permissions: [permission],
    resourceClass: 'general',
    input: { types: ['video'], schema: object({ sourceVersionId: string({ minLength: 1 }) }) },
    output: { types: ['video'], schema: object({ sourceVersionId: string({ minLength: 1 }) }) },
    execute: (input) => ({ sourceVersionId: input.sourceVersionId }),
  })
}

export function namespaceEffect(): ExtensionDefinition {
  return defineExtension({
    kind: 'effect',
    name: 'effect.namespace',
    version: '1.0.0',
    featureId: 'MP-003',
    title: '命名空间探针',
    workbenches: ['ic', 'cy', 'jm'],
    permissions: [EXTENSION_PERMISSIONS.mediaRead],
    resourceClass: 'render',
    input: { types: ['video'], schema: object({ sourceVersionId: string({ minLength: 1 }) }) },
    output: {
      types: ['video'],
      schema: object({
        namespace: string({ minLength: 1 }),
        taskId: string({ minLength: 1 }),
        attemptId: string({ minLength: 1 }),
      }),
    },
    execute: (input, context) => ({
      namespace: context.ownerNamespace,
      taskId: context.taskId,
      attemptId: context.attemptId,
    }),
  })
}

export function statusEffect(): ExtensionDefinition {
  return defineExtension({
    kind: 'provider',
    name: 'model.status',
    version: '1.0.0',
    featureId: 'MP-005',
    title: '任务状态供应商',
    workbenches: ['jm'],
    permissions: [EXTENSION_PERMISSIONS.modelInvoke],
    resourceClass: 'generation',
    input: { types: ['generation.request'], schema: object({ prompt: string({ minLength: 1 }) }) },
    output: { types: ['generation.result'], schema: object({ status: oneOf(['queued', 'succeeded']) }) },
    execute: () => ({ status: 'queued' }),
  })
}
