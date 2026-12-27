import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.ts'
import { directCues } from './books/creation-cues.ts'
import { motionCue, type MotionCue } from './books/creation-cue-pool.ts'
import { BookError } from './books/errors.ts'
import type { StudioScene } from './books/studio-types.ts'
import { bundleBookEffect, type BookBundleRow } from './gallery/book-bundle.ts'

export function cuePool(rows: readonly BookBundleRow[], now: Date) {
  const pool = new Map<string, MotionCue>()
  for (const row of rows) {
    const entry = bundleBookEffect(row, now)
    const cue = entry && motionCue(row.sourceKey, entry)
    if (cue) pool.set(cue.id, cue)
  }
  return [...pool.values()]
}

async function currentPool(runtime: BookStudioRuntime, scope: ServiceScope) {
  const rows = await runtime.bundles.sharedCyStyles(scope)
  return cuePool(rows, new Date())
}

export async function planBookCues(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  scenes: readonly StudioScene[],
  seed: string,
) {
  return directCues(scenes, await currentPool(runtime, scope), seed)
}

// 旧排版不补抽。已确认的画面不得在撤回后静默换成另一个效果。
export async function verifyBookCues(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  scenes: readonly StudioScene[],
) {
  if (!scenes.some((s) => s.motionCue)) return
  const pool = await currentPool(runtime, scope)
  for (const { motionCue: cue } of scenes) {
    if (
      cue &&
      !pool.some(
        (c) => c.id === cue.id && c.name === cue.name && c.variant === cue.variant && c.kind === cue.kind,
      )
    ) {
      throw new BookError('BOOK_STYLE_INVALID', '镜头效果已变更或不可用，请重新生成排版。')
    }
  }
}
