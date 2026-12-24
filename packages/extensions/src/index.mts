export {
  type ExtensionAssetGrant,
  type ExtensionCaller,
  type ExtensionExecutionContext,
  type ExtensionOutputReference,
  type ExtensionProgress,
} from './access.mts'
export {
  defineExtension,
  type ExtensionDefinition,
  type ExtensionDefinitionSpec,
  type ExtensionDescriptor,
  type ExtensionPort,
  type ExtensionPortDescriptor,
} from './definition.mts'
export { EXTENSION_ERROR_CODES, ExtensionError, type ExtensionErrorCode } from './errors.mts'
export { exampleExtensions } from './examples.mts'
export {
  EXTENSION_KINDS,
  EXTENSION_PERMISSIONS,
  RESOURCE_CLASSES,
  WORKBENCH_KINDS,
  WORKSPACE_ROLES,
  extensionKey,
  type ExtensionIdentity,
  type ExtensionKind,
  type ExtensionLock,
  type KnownExtensionPermission,
  type ResourceClass,
  type WorkbenchKind,
  type WorkspaceRole,
} from './kinds.mts'
export {
  createExtensionRegistry,
  type ExtensionInvocationResult,
  type ExtensionInvokeRequest,
  type ExtensionQuery,
  type ExtensionRegistry,
} from './registry.mts'
export {
  array,
  boolean,
  literal,
  number,
  object,
  oneOf,
  optional,
  string,
  type AnySchema,
  type ArrayOptions,
  type NumberOptions,
  type ObjectOptions,
  type ObjectOutput,
  type Schema,
  type SchemaIssue,
  type SchemaSpec,
  type SchemaValidation,
  type StringOptions,
} from './schema.mts'
export { validateSchema } from './schema-validation.mts'
export { isCompatibleUpgrade, isValidVersion, parseVersion, type SemanticVersion } from './semver.mts'
