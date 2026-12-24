export const EXTENSION_KINDS = ['node', 'provider', 'effect', 'exporter'] as const
export type ExtensionKind = (typeof EXTENSION_KINDS)[number]

export const WORKBENCH_KINDS = ['ic', 'cy', 'jm'] as const
export type WorkbenchKind = (typeof WORKBENCH_KINDS)[number]

export const WORKSPACE_ROLES = ['owner', 'admin', 'member', 'viewer'] as const
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number]

export const RESOURCE_CLASSES = ['general', 'render', 'vision', 'generation'] as const
export type ResourceClass = (typeof RESOURCE_CLASSES)[number]

export const EXTENSION_PERMISSIONS = {
  mediaRead: 'media.read',
  mediaWrite: 'media.write',
  modelInvoke: 'model.invoke',
  renderExecute: 'render.execute',
  exportDeliver: 'export.deliver',
} as const

export type KnownExtensionPermission = (typeof EXTENSION_PERMISSIONS)[keyof typeof EXTENSION_PERMISSIONS]

const namePattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u
const featureIdPattern = /^[A-Z]{2,5}-\d{3}(?:-[A-Z0-9]+)?$/u
const permissionPattern = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)+$/u
const ioTypePattern = /^[a-z][a-z0-9]*(?:[./-][a-z0-9]+)*$/u

export type ExtensionIdentity = {
  readonly kind: ExtensionKind
  readonly name: string
  readonly version: string
}

export type ExtensionLock = ExtensionIdentity

function memberOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value)
}

export function isExtensionKind(value: unknown): value is ExtensionKind {
  return memberOf(EXTENSION_KINDS, value)
}

export function isWorkbenchKind(value: unknown): value is WorkbenchKind {
  return memberOf(WORKBENCH_KINDS, value)
}

export function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return memberOf(WORKSPACE_ROLES, value)
}

export function isResourceClass(value: unknown): value is ResourceClass {
  return memberOf(RESOURCE_CLASSES, value)
}

export function isValidExtensionName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 120 && namePattern.test(value)
}

export function isValidFeatureId(value: unknown): value is string {
  return typeof value === 'string' && featureIdPattern.test(value)
}

export function isValidPermission(value: unknown): value is string {
  return typeof value === 'string' && permissionPattern.test(value)
}

export function isValidIoType(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 80 && ioTypePattern.test(value)
}

export function extensionIdentityKey(kind: ExtensionKind, name: string): string {
  return `${kind}:${name}`
}

export function extensionKey(identity: ExtensionIdentity): string {
  return `${identity.kind}:${identity.name}@${identity.version}`
}
