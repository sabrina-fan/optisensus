import { runAdapter } from '../adapter.mts'
import { buildConcatJob, type ConcatJobInput } from '../../../apps/api/src/mp-003-composition.ts'
import { mapPreviewTime, tailSelectionOf } from '../../../apps/api/src/mp-003-preview.ts'
import type { ProbeResultV3, ReadGrantV3 } from '../../../apps/api/src/mp-003-contract.ts'

type Preview = { op: 'preview'; probe: ProbeResultV3; seconds: string | null }
type Concat = Omit<ConcatJobInput, 'readGrantFor'> & { op: 'concat'; grants: ReadGrantV3[] }

await runAdapter((input: Preview | Concat) => {
  if (input.op === 'preview') {
    const result =
      input.seconds === null ? tailSelectionOf(input.probe) : mapPreviewTime(input.probe, input.seconds)
    return result.ok ? { ok: result.ok, selection: result.selection } : { ok: result.ok, code: result.code }
  }
  const result = buildConcatJob({
    ...input,
    readGrantFor: (_, index) => {
      const grant = input.grants[index]
      if (!grant) throw new Error('缺少合成读授权')
      return grant
    },
  })
  if (!result.ok) return { ok: result.ok, code: result.code }
  const { operation, output, transfer } = result.request
  return { ok: result.ok, operation, versions: transfer.readGrants.map((g) => g.objectVersion), output }
})
