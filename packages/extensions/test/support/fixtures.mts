import assert from 'node:assert/strict'
import {
  defineExtension,
  EXTENSION_PERMISSIONS,
  ExtensionError,
  object,
  string,
  type ExtensionCaller,
  type ExtensionDefinition,
  type ExtensionErrorCode,
  type ExtensionExecutionContext,
  type ExtensionKind,
  type ExtensionProgress,
  type WorkbenchKind,
} from '../../src/index.mts'

export const NAMESPACE = `ns_${'a'.repeat(32)}`

export function caller(overrides: Partial<ExtensionCaller> = {}): ExtensionCaller {
  return {
    ownerNamespace: NAMESPACE,
    workbench: 'ic',
    role: 'member',
    permissions: Object.values(EXTENSION_PERMISSIONS),
    ...overrides,
  }
}

export type ContextProbe = {
  readonly progress: ExtensionProgress[]
  readonly assetsRead: string[]
  readonly registered: unknown[]
}

export function testContext(overrides: Partial<ExtensionExecutionContext> = {}): {
  context: ExtensionExecutionContext
  probe: ContextProbe
} {
  const probe: ContextProbe = { progress: [], assetsRead: [], registered: [] }
  const context: ExtensionExecutionContext = {
    taskId: 'task-synthetic-1',
    attemptId: 'attempt-synthetic-1',
    ownerNamespace: NAMESPACE,
    signal: new AbortController().signal,
    reportProgress: (progress) => probe.progress.push(progress),
    readAsset: (assetVersionId) => {
      probe.assetsRead.push(assetVersionId)
      return Promise.resolve({
        assetVersionId,
        url: `https://assets.example.test/${assetVersionId}`,
        expiresAt: '2026-12-24T09:00:00.000Z',
      })
    },
    registerOutput: (output) => {
      probe.registered.push(output)
      return Promise.resolve({ outputId: `out-${probe.registered.length}` })
    },
    ...overrides,
  }
  return { context, probe }
}

export type GrainOptions = {
  readonly version: string
  readonly marker: string
  readonly kind?: ExtensionKind
  readonly name?: string
  readonly inputTypes?: readonly string[]
  readonly workbenches?: readonly WorkbenchKind[]
  readonly permissions?: readonly string[]
}

export function grainEffect(options: GrainOptions): ExtensionDefinition {
  return defineExtension({
    kind: options.kind ?? 'effect',
    name: options.name ?? 'effect.film-grain',
    version: options.version,
    featureId: 'MP-003',
    title: '胶片颗粒',
    workbenches: options.workbenches ?? ['ic', 'cy', 'jm'],
    permissions: options.permissions ?? [EXTENSION_PERMISSIONS.mediaRead, EXTENSION_PERMISSIONS.mediaWrite],
    resourceClass: 'render',
    input: {
      types: options.inputTypes ?? ['video'],
      schema: object({ videoVersionId: string({ minLength: 1 }) }),
    },
    output: {
      types: ['video'],
      schema: object({ marker: string({ minLength: 1 }) }),
    },
    execute: (input) => ({ marker: `${options.marker}:${input.videoVersionId}` }),
  })
}

export async function rejectsWithCode(
  promise: Promise<unknown>,
  code: ExtensionErrorCode,
): Promise<ExtensionError> {
  try {
    await promise
  } catch (error: unknown) {
    assert.ok(error instanceof ExtensionError, '应抛出 ExtensionError')
    assert.equal(error.code, code)
    return error
  }
  return assert.fail(`预期以 ${code} 失败`)
}
