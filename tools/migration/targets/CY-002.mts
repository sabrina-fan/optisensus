import { runAdapter } from '../adapter.mts'
import { buildComparison } from '../../../apps/api/src/library/comparison.ts'
import type { LocalLibraryFile } from '../../../apps/api/src/library/policy.ts'
import { selectShots } from '../../../apps/api/src/library/selector.ts'
import type { LibraryItemRecord, SelectionInput } from '../../../apps/api/src/library/types.ts'

type Input = SelectionInput | { files: LocalLibraryFile[]; remote: LibraryItemRecord[] }

await runAdapter((input: Input) => {
  if ('files' in input) {
    const { files, ignored } = buildComparison(input.files, input.remote)
    return {
      files: files.map(({ relativePath, change, uploadRequired }) => [relativePath, change, uploadRequired]),
      ignored,
    }
  }
  return selectShots(input).map(({ scene, itemId, tag, durationFrames }) => [
    scene,
    itemId,
    tag,
    durationFrames,
  ])
})
