export { mapExtensionError } from './errors.ts'
export { ExtensionOperations, type ExtensionOperationsDeps } from './operations.ts'
export { extensionPermissionsForRole } from './permissions.ts'
export {
  requireWriter,
  resolveExtensionScope,
  type ExtensionDatabasePort,
  type ExtensionEntitlement,
  type ExtensionGuardFailure,
  type ExtensionGuardPort,
  type ExtensionIdentityPort,
  type ExtensionMembership,
  type ExtensionScope,
  type ExtensionScopePorts,
  type ExtensionScopeRequest,
  type ExtensionScopeStore,
  type ExtensionWorkspace,
} from './scope.ts'
export { parseExtensionQuery, parseInvokeBody, parseUpgradeBody } from './validation.ts'
export { ExtensionOutputLedger } from './outputs.ts'
