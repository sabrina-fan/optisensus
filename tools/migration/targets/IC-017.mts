import { runAdapter, useCompiledApi } from '../adapter.mts'
import { isDeepStrictEqual } from 'node:util'
import type { ScriptGraph } from '../../../apps/api/src/script-video/types.ts'
import type { PreviewInput } from '../../../apps/api/src/script-video/policy.ts'

useCompiledApi()
const { prepareNewSnapshot, prepareUpdatedSnapshot, previewOf } =
  await import('../../../apps/api/src/script-video/copies-build.ts')
const { ScriptVideoError } = await import('../../../apps/api/src/script-video/errors.ts')
const { buildScriptGraph, storyboardMapOf } = await import('../../../apps/api/src/script-video/graph.ts')
const { exampleDetailView } = await import('../../../apps/api/src/script-video/examples.ts')
function size(graph: ScriptGraph) {
  return [graph.nodes.length, graph.edges.length]
}

function edit(exampleId: string, scriptsText: string) {
  const original = structuredClone(exampleDetailView(exampleId))
  const copy = (name: string) =>
    prepareNewSnapshot({ sourceExampleId: exampleId, name, requestKey: name }).snapshot
  const first = copy('first')
  const other = copy('other')
  const before = structuredClone(first.rows)
  const edited = prepareUpdatedSnapshot(first, { expectedVersion: 1, scriptsText }).snapshot
  if (!original) throw new Error('缺少原始示例')
  return {
    original: size(original.preview),
    edited: size(buildScriptGraph(edited)),
    originalUnchanged: isDeepStrictEqual(original, exampleDetailView(exampleId)),
    priorUnchanged: isDeepStrictEqual(before, first.rows),
    otherUnchanged: isDeepStrictEqual(before, other.rows),
  }
}
type Input = PreviewInput & { exampleId?: string; tasks?: Parameters<typeof storyboardMapOf>[0] }
await runAdapter((input: Input) => {
  if (input.exampleId !== undefined) {
    try {
      return edit(input.exampleId, input.scriptsText)
    } catch (error) {
      if (error instanceof ScriptVideoError && error.code === 'SCRIPT_VIDEO_EXAMPLE_NOT_FOUND')
        return { error: error.code }
      throw error
    }
  }
  const { tasks, ...draft } = input
  const { snapshot } = prepareNewSnapshot({ ...draft, name: '港口', requestKey: 'port' })
  const graph = buildScriptGraph({ ...snapshot, storyboards: storyboardMapOf(tasks ?? []) })
  if (tasks)
    return graph.nodes.filter((node) => node.role === 'prompt').map((node) => [node.rowIndex, node.content])
  return {
    preview: size(previewOf(draft).graph),
    created: size(graph),
    rows: graph.rows.map((row) => [row.ratio, row.seconds]),
  }
})
