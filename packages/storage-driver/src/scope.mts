import { createHash } from 'node:crypto'
import { StorageDriverError } from './errors.mts'

export interface ProjectScope {
  readonly ownerNamespace: string
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly policyFingerprint?: string
}

function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function validLabel(value: unknown, name: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 256 ||
    value.trim().length !== value.length ||
    hasControl(value)
  ) {
    throw new StorageDriverError('CACHE_INVALID', `${name} 不合法`)
  }
  return value
}

export function validateProjectScope(scope: ProjectScope): ProjectScope {
  if (typeof scope !== 'object' || scope === null) {
    throw new StorageDriverError('CACHE_INVALID', '项目作用域不合法')
  }
  const base = {
    ownerNamespace: validLabel(scope.ownerNamespace, 'ownerNamespace'),
    workspaceId: validLabel(scope.workspaceId, 'workspaceId'),
    workbench: validLabel(scope.workbench, 'workbench'),
    projectId: validLabel(scope.projectId, 'projectId'),
  }
  if (scope.policyFingerprint === undefined) return base
  return { ...base, policyFingerprint: validLabel(scope.policyFingerprint, 'policyFingerprint') }
}

export function projectScopeDigest(scope: ProjectScope): string {
  const validated = validateProjectScope(scope)
  const canonical = JSON.stringify([
    'optisensus-storage-scope-v1',
    validated.ownerNamespace,
    validated.workspaceId,
    validated.workbench,
    validated.projectId,
    validated.policyFingerprint ?? '',
  ])
  return createHash('sha256').update(canonical).digest('hex')
}

export function validateSha256(sha256: string): string {
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(sha256)) {
    throw new StorageDriverError('CACHE_INVALID', 'sha256 不合法')
  }
  return sha256
}

export function validateByteSize(byteSize: number): number {
  if (!Number.isSafeInteger(byteSize) || byteSize < 1) {
    throw new StorageDriverError('CACHE_INVALID', 'byteSize 不合法')
  }
  return byteSize
}
