import { runAdapter } from '../adapter.mts'
import {
  createExtensionRegistry,
  exampleExtensions,
  ExtensionError,
  type ExtensionCaller,
  type ExtensionQuery,
  type ExtensionLock,
  type ExtensionInvokeRequest,
} from '../../../packages/extensions/src/index.mts'

type Input =
  | { caller: ExtensionCaller; query: ExtensionQuery }
  | { target: ExtensionLock; upgrade: string }
  | Omit<ExtensionInvokeRequest, 'context'>

await runAdapter(async (input: Input) => {
  const registry = createExtensionRegistry(exampleExtensions)
  if ('query' in input) return registry.discover(input.caller, input.query).map((item) => item.kind)
  const node = exampleExtensions.find((item) => item.kind === 'node')
  if (!node) throw new Error('缺少示例节点')
  registry.register(['1.1.0', '2.0.0'].map((version) => ({ ...node, version })))
  const registered: unknown[] = []
  try {
    if ('upgrade' in input) return { lock: registry.upgradeLock(input.target, input.upgrade) }
    const result = await registry.invoke({
      ...input,
      context: {
        taskId: 'demo',
        attemptId: 'first',
        ownerNamespace: 'ns-demo',
        signal: new AbortController().signal,
        reportProgress: () => {},
        readAsset: () => {
          throw new Error('禁止访问素材')
        },
        registerOutput: async (output) => ({ outputId: String(registered.push(output)) }),
      },
    })
    return { version: result.extension.version, registered }
  } catch (error) {
    if (
      !(error instanceof ExtensionError) ||
      ![
        'EXTENSION_INCOMPATIBLE',
        'EXTENSION_FORBIDDEN',
        'EXTENSION_INPUT_INVALID',
        'EXTENSION_IO_MISMATCH',
        'EXTENSION_VERSION_NOT_FOUND',
      ].includes(error.code)
    )
      throw error
    return { error: error.code, registered }
  }
})
