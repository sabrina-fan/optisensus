import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { createLibrary, libraryBody, personBytes, uploadMedia, voiceBytes } from './jm-http-flow.mts'
import type { JmAuthorizationInput, JmLibraryView } from './jm-http-types.mts'

export type ReadyLibraryInput = {
  purpose?: string
  name?: string
  authorization?: JmAuthorizationInput
  seed?: number
  person?: Buffer
  voice?: Buffer
}

export async function createReadyLibrary(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: ReadyLibraryInput = {},
): Promise<JmLibraryView> {
  const overrides: Record<string, unknown> = {}
  if (input.purpose !== undefined) overrides.purpose = input.purpose
  if (input.name !== undefined) overrides.name = input.name
  if (input.authorization !== undefined) overrides.authorization = input.authorization
  const library = await createLibrary(ctx, group, libraryBody(overrides))
  const seed = input.seed ?? 11
  await uploadMedia(ctx, group, library.id, {
    role: 'person',
    fileName: '人物.mp4',
    contentType: 'video/mp4',
    bytes: input.person ?? personBytes(seed),
  })
  const final = await uploadMedia(ctx, group, library.id, {
    role: 'voice',
    fileName: '音色.mp3',
    contentType: 'audio/mpeg',
    bytes: input.voice ?? voiceBytes(seed),
  })
  return final.library
}
