export { createStorageDriver } from './driver.mts'
export type {
  MaterializeRequest,
  MaterializedObject,
  ProjectCache,
  StorageDriver,
  StorageDriverFaults,
  StorageDriverOptions,
} from './driver.mts'
export { StorageDriverError, type StorageDriverErrorCode } from './errors.mts'
export { projectScopeDigest, validateProjectScope, type ProjectScope } from './scope.mts'
export type { StorageDriverStats } from './cache-index.mts'
