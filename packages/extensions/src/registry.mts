import {
  authorizationFailure,
  type ExtensionAccessRequirements,
  type ExtensionCaller,
  type ExtensionExecutionContext,
  type ExtensionOutputReference,
} from './access.mts'
import {
  descriptorOf,
  normalizeDefinition,
  type ExtensionDefinition,
  type ExtensionDescriptor,
} from './definition.mts'
import { ExtensionError } from './errors.mts'
import {
  EXTENSION_KINDS,
  extensionKey,
  type ExtensionKind,
  type ExtensionLock,
  type ResourceClass,
  type WorkbenchKind,
} from './kinds.mts'
import { validateSchema } from './schema-validation.mts'
import { compareVersionStrings, isCompatibleUpgrade, isValidVersion } from './semver.mts'

export type ExtensionQuery = {
  readonly kind?: ExtensionKind
  readonly name?: string
  readonly version?: string
  readonly compatibleWith?: string
  readonly inputType?: string
  readonly outputType?: string
  readonly workbench?: WorkbenchKind
  readonly resourceClass?: ResourceClass
}

export type ExtensionInvokeRequest = {
  readonly target: ExtensionLock
  readonly caller: ExtensionCaller
  readonly input: unknown
  readonly context: ExtensionExecutionContext
  readonly inputType?: string
  readonly outputType?: string
}

export type ExtensionInvocationResult = {
  readonly extension: ExtensionDescriptor
  readonly output: unknown
  readonly outputRef: ExtensionOutputReference
}

export type ExtensionRegistry = {
  register(definitions: ExtensionDefinition | readonly ExtensionDefinition[]): void
  discover(caller: ExtensionCaller, query?: ExtensionQuery): readonly ExtensionDescriptor[]
  invoke(request: ExtensionInvokeRequest): Promise<ExtensionInvocationResult>
  upgradeLock(lock: ExtensionLock, targetVersion: string): ExtensionLock
}

type Registered = {
  readonly definition: ExtensionDefinition
  readonly descriptor: ExtensionDescriptor
}

function kindOrder(kind: ExtensionKind): number {
  return EXTENSION_KINDS.indexOf(kind)
}

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function compareDescriptors(left: ExtensionDescriptor, right: ExtensionDescriptor): number {
  return (
    kindOrder(left.kind) - kindOrder(right.kind) ||
    compareText(left.name, right.name) ||
    compareVersionStrings(right.version, left.version)
  )
}

function validateQuery(query: ExtensionQuery): void {
  if (query.version !== undefined && !isValidVersion(query.version)) {
    throw new ExtensionError('EXTENSION_VERSION_INVALID', `版本筛选无效：${query.version}`, {
      field: 'version',
    })
  }
  if (query.compatibleWith !== undefined && !isValidVersion(query.compatibleWith)) {
    throw new ExtensionError('EXTENSION_VERSION_INVALID', `兼容版本基准无效：${query.compatibleWith}`, {
      field: 'compatibleWith',
    })
  }
}

function matchesIdentity(descriptor: ExtensionDescriptor, query: ExtensionQuery): boolean {
  if (query.kind !== undefined && descriptor.kind !== query.kind) return false
  if (query.name !== undefined && descriptor.name !== query.name) return false
  if (query.workbench !== undefined && !descriptor.workbenches.includes(query.workbench)) return false
  if (query.resourceClass !== undefined && descriptor.resourceClass !== query.resourceClass) return false
  return true
}

function matchesVersion(descriptor: ExtensionDescriptor, query: ExtensionQuery): boolean {
  if (query.version !== undefined && descriptor.version !== query.version) return false
  if (query.compatibleWith !== undefined && !isCompatibleUpgrade(query.compatibleWith, descriptor.version)) {
    return false
  }
  return true
}

function matchesIo(descriptor: ExtensionDescriptor, query: ExtensionQuery): boolean {
  if (query.inputType !== undefined && !descriptor.input.types.includes(query.inputType)) return false
  if (query.outputType !== undefined && !descriptor.output.types.includes(query.outputType)) return false
  return true
}

function matchesQuery(descriptor: ExtensionDescriptor, query: ExtensionQuery): boolean {
  return (
    matchesIdentity(descriptor, query) && matchesVersion(descriptor, query) && matchesIo(descriptor, query)
  )
}

function resolveExact(entries: ReadonlyMap<string, Registered>, target: ExtensionLock): Registered {
  if (!isValidVersion(target.version)) {
    throw new ExtensionError('EXTENSION_VERSION_INVALID', `扩展版本无效：${target.version}`, {
      field: 'version',
      version: target.version,
    })
  }
  const key = extensionKey(target)
  const registered = entries.get(key)
  if (registered) return registered
  const sameExtension = [...entries.values()].filter(
    (entry) => entry.descriptor.kind === target.kind && entry.descriptor.name === target.name,
  )
  if (sameExtension.length > 0) {
    const available = sameExtension.map((entry) => entry.descriptor.version).sort(compareVersionStrings)
    throw new ExtensionError('EXTENSION_VERSION_NOT_FOUND', `扩展版本不存在：${key}`, {
      extension: key,
      available,
    })
  }
  throw new ExtensionError('EXTENSION_NOT_FOUND', `扩展不存在：${target.kind}:${target.name}`, {
    kind: target.kind,
    name: target.name,
  })
}

function assertAuthorized(
  requirements: ExtensionAccessRequirements,
  caller: ExtensionCaller,
  key: string,
): void {
  const failure = authorizationFailure(requirements, caller)
  if (failure) {
    throw new ExtensionError('EXTENSION_FORBIDDEN', '无权执行该扩展', { extension: key, ...failure })
  }
}

function assertNamespace(caller: ExtensionCaller, context: ExtensionExecutionContext, key: string): void {
  if (context.ownerNamespace !== caller.ownerNamespace) {
    throw new ExtensionError('EXTENSION_FORBIDDEN', '无权访问该扩展命名空间', {
      extension: key,
      reason: 'namespace_mismatch',
    })
  }
}

function assertRequestedTypes(
  descriptor: ExtensionDescriptor,
  inputType: string | undefined,
  outputType: string | undefined,
): void {
  const key = extensionKey(descriptor)
  if (inputType !== undefined && !descriptor.input.types.includes(inputType)) {
    throw new ExtensionError('EXTENSION_IO_MISMATCH', '扩展不支持请求的输入类型', {
      extension: key,
      direction: 'input',
      requested: inputType,
      supported: descriptor.input.types,
    })
  }
  if (outputType !== undefined && !descriptor.output.types.includes(outputType)) {
    throw new ExtensionError('EXTENSION_IO_MISMATCH', '扩展不支持请求的输出类型', {
      extension: key,
      direction: 'output',
      requested: outputType,
      supported: descriptor.output.types,
    })
  }
}

function frozenContext(context: ExtensionExecutionContext): ExtensionExecutionContext {
  return Object.freeze({
    taskId: context.taskId,
    attemptId: context.attemptId,
    ownerNamespace: context.ownerNamespace,
    signal: context.signal,
    reportProgress: context.reportProgress,
    readAsset: context.readAsset,
    registerOutput: context.registerOutput,
  })
}

function cancelled(key: string): ExtensionError {
  return new ExtensionError('EXTENSION_CANCELLED', '扩展执行已取消', { extension: key })
}

function upgradeLockFor(
  entries: ReadonlyMap<string, Registered>,
  lock: ExtensionLock,
  targetVersion: string,
): ExtensionLock {
  if (!isValidVersion(lock.version)) {
    throw new ExtensionError('EXTENSION_VERSION_INVALID', `扩展版本无效：${lock.version}`, {
      field: 'lock',
      version: lock.version,
    })
  }
  if (!isValidVersion(targetVersion)) {
    throw new ExtensionError('EXTENSION_VERSION_INVALID', `目标版本无效：${targetVersion}`, {
      field: 'targetVersion',
      version: targetVersion,
    })
  }
  if (!isCompatibleUpgrade(lock.version, targetVersion)) {
    throw new ExtensionError('EXTENSION_INCOMPATIBLE', `不能升级到不兼容版本：${targetVersion}`, {
      extension: extensionKey(lock),
      locked: lock.version,
      target: targetVersion,
    })
  }
  resolveExact(entries, lock)
  resolveExact(entries, { kind: lock.kind, name: lock.name, version: targetVersion })
  return Object.freeze({ kind: lock.kind, name: lock.name, version: targetVersion })
}

function registerInto(
  entries: Map<string, Registered>,
  definitions: ExtensionDefinition | readonly ExtensionDefinition[],
): void {
  const candidates: readonly unknown[] = Array.isArray(definitions) ? definitions : [definitions]
  const staged = new Map<string, Registered>()
  for (const candidate of candidates) {
    const definition = normalizeDefinition(candidate)
    const descriptor = descriptorOf(definition)
    const key = extensionKey(descriptor)
    if (entries.has(key) || staged.has(key)) {
      throw new ExtensionError('EXTENSION_ALREADY_REGISTERED', `扩展版本已注册：${key}`, {
        extension: key,
      })
    }
    staged.set(key, { definition, descriptor })
  }
  for (const [key, registered] of staged) entries.set(key, registered)
}

function discoverFrom(
  entries: ReadonlyMap<string, Registered>,
  caller: ExtensionCaller,
  query: ExtensionQuery = {},
): readonly ExtensionDescriptor[] {
  validateQuery(query)
  const matches: ExtensionDescriptor[] = []
  for (const registered of entries.values()) {
    if (!matchesQuery(registered.descriptor, query)) continue
    if (authorizationFailure(registered.definition, caller)) continue
    matches.push(registered.descriptor)
  }
  matches.sort(compareDescriptors)
  return Object.freeze(matches)
}

async function invokeFrom(
  entries: ReadonlyMap<string, Registered>,
  request: ExtensionInvokeRequest,
): Promise<ExtensionInvocationResult> {
  const registered = resolveExact(entries, request.target)
  const key = extensionKey(registered.descriptor)
  assertAuthorized(registered.definition, request.caller, key)
  assertNamespace(request.caller, request.context, key)
  assertRequestedTypes(registered.descriptor, request.inputType, request.outputType)
  if (request.context.signal.aborted) throw cancelled(key)
  const input = validateSchema(registered.definition.input.schema, request.input)
  if (!input.ok) {
    throw new ExtensionError('EXTENSION_INPUT_INVALID', '扩展输入不符合声明模式', {
      extension: key,
      issues: input.issues,
    })
  }
  const executionContext = frozenContext(request.context)
  const rawOutput = await registered.definition.execute(input.value, executionContext)
  if (request.context.signal.aborted) throw cancelled(key)
  const output = validateSchema(registered.definition.output.schema, rawOutput)
  if (!output.ok) {
    throw new ExtensionError('EXTENSION_OUTPUT_INVALID', '扩展输出不符合声明模式', {
      extension: key,
      issues: output.issues,
    })
  }
  const outputRef = await request.context.registerOutput(output.value)
  return { extension: registered.descriptor, output: output.value, outputRef }
}

export function createExtensionRegistry(initial: readonly ExtensionDefinition[] = []): ExtensionRegistry {
  const entries = new Map<string, Registered>()
  registerInto(entries, initial)
  return Object.freeze({
    register: (definitions) => registerInto(entries, definitions),
    discover: (caller, query) => discoverFrom(entries, caller, query),
    invoke: (request) => invokeFrom(entries, request),
    upgradeLock: (lock, targetVersion) => upgradeLockFor(entries, lock, targetVersion),
  })
}
