import type { FreePrepared, FreeRenderContext } from './book-creation-free-finalize.ts'
import { freezeCreationSound, authorizedEffects } from './book-creation-foley.ts'
import { creationSoundPlan } from './book-creation-sound.ts'
import { creationFilmAudio } from './book-studio-finalize-support.ts'
import type { FreeFilm } from './books/free-film.ts'

export async function freeFilmSound(input: FreeRenderContext, prepared: FreePrepared, film: FreeFilm) {
  const { draft } = prepared
  const original = {
    audio: prepared.audioBytes,
    audioContentType: draft.audio!.contentType,
    audioFileName: draft.audio!.fileName,
  }
  if (input.run.request.soundProfile === undefined) return { film, track: original }
  const scenes = await freezeCreationSound(
    input.ctx,
    draft,
    film.map((shot) => shot.scene),
    input.run.request,
  )
  const plan = creationSoundPlan({ ...draft, scenes })!
  const effects = await authorizedEffects(input.ctx, plan)
  const track = await creationFilmAudio(original, plan, effects, true)
  return { film: film.map((shot, i) => ({ ...shot, scene: scenes[i]! })), track }
}
