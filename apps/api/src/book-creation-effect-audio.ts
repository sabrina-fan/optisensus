import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { decodePcm, type MediaEnv } from './sound-media-tools.ts'
import type { SoundSnapshot } from './sound/types.ts'
import { BookError } from './books/errors.ts'

export async function decodeEffects(
  media: MediaEnv,
  plan: SoundSnapshot,
  effects: ReadonlyMap<string, Buffer>,
) {
  const tracks = new Map<string, Float32Array>()
  const decoded = new Map<string, Float32Array>()
  for (const e of plan.externalSounds) {
    let pcm = decoded.get(e.sha256)
    if (!pcm) {
      const bytes = effects.get(e.sha256)
      if (!bytes) throw new BookError('BOOK_RENDER_FAILED', '缺少冻结音效。')
      const path = join(media.inputRoot, 'effect-' + decoded.size + '.bin')
      await writeFile(path, bytes, { mode: 0o444 })
      pcm = await decodePcm(media, path, {
        label: '解码审核音效',
        maxOutputBytes: 48000 * 8 * 5,
        errorCode: 'SOUND_RENDER_FAILED',
      }).catch(() => {
        throw new BookError('BOOK_RENDER_FAILED', '无法解码审核音效。')
      })
      decoded.set(e.sha256, pcm)
    }
    tracks.set(e.actionId, pcm)
  }
  return tracks
}
