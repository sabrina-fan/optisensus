import { runAdapter } from '../adapter.mts'
import type { JmFinalCompositionRecord } from '../../../apps/api/src/jm/composition-types.ts'
import type { CompositionClipProbe } from '../../../apps/api/src/jm/composition-validation.ts'

const { parseComposeBody } = await import('../../../apps/api/src/jm/composition-policy.ts')
const { compositionTimingOf, validateCompositionInputs, validateCompositionOutput } =
  await import('../../../apps/api/src/jm/composition-validation.ts')
const { classifyCompositions, compositionView } = await import('../../../apps/api/src/jm/composition-view.ts')

const format = {
  width: 720,
  height: 1280,
  fps: 24,
  videoCodec: 'h264',
  pixelFormat: 'yuv420p',
  audioCodec: 'aac',
  audioSampleRate: 44100,
  audioChannels: 1,
}
function probe(
  durationSeconds: number,
  frameCount: number,
  streams?: Partial<CompositionClipProbe>,
): CompositionClipProbe {
  return {
    ...format,
    hasAudio: true,
    hasVideo: true,
    videoStartSeconds: 0,
    audioStartSeconds: 0,
    durationSeconds,
    frameCount,
    containerDurationSeconds: durationSeconds,
    audioDurationSeconds: durationSeconds,
    ...streams,
  }
}

type Film = [
  id: string,
  versionNumber: number,
  seconds: number,
  frames: number,
  secondId: string,
  secondVersion: number,
]
function filmArchive(id: string) {
  return {
    platformVersionId: id,
    holderId: id,
    assetId: id,
    assetLinkId: id,
    assetName: id,
    archiveId: id,
    archiveItemId: id,
    archiveKey: id,
    archiveDate: '2026-12-01',
    archiveManifestSha256: 'b'.repeat(64),
  }
}
function film([
  id,
  versionNumber,
  durationSeconds,
  frameCount,
  secondId,
  secondVersion,
]: Film): JmFinalCompositionRecord {
  const media = { contentType: 'video/mp4', byteSize: 1000, sha256: 'a'.repeat(64) }
  const createdAt = '2026-12-01T00:00:00Z'
  const source = { ...media, width: 720, height: 1280, fps: 24, hasAudio: true }
  return {
    ...media,
    ...format,
    id,
    versionNumber,
    durationSeconds,
    frameCount,
    fileName: id + '.mp4',
    taskId: 'task',
    workspaceId: 'space',
    ownerNamespace: 'owner',
    workbench: 'jm',
    projectId: 'project',
    sourceSegments: [
      {
        ...source,
        index: 0,
        versionId: 'a1',
        versionNumber: 1,
        fileName: 'a.mp4',
        durationSeconds: 4,
        frameCount: 96,
      },
      {
        ...source,
        index: 1,
        versionId: secondId,
        versionNumber: secondVersion,
        fileName: secondId + '.mp4',
        durationSeconds: durationSeconds - 4,
        frameCount: frameCount - 96,
      },
    ],
    ...filmArchive(id),
    licenseProvider: 'jimeng',
    licenseAuthorized: true,
    watermarkErase: false,
    createdByUserId: 'author',
    createdAt,
    updatedAt: createdAt,
  }
}

type Input =
  | { body: unknown }
  | { active: [string, number]; films: Film[] }
  | {
      clips: [number, number]
      first?: Partial<CompositionClipProbe>
      second?: Partial<CompositionClipProbe>
      output?: [number, number]
      streams?: Partial<CompositionClipProbe>
    }
await runAdapter((input: Input) => {
  if ('body' in input) {
    const result = parseComposeBody(input.body)
    return result.ok ? { watermarkErase: result.value.watermarkErase } : { error: result.code }
  }
  if ('films' in input) {
    const records = input.films.map(film)
    const [versionId, versionNumber] = input.active
    const state = classifyCompositions(records, [
      { index: 0, versionId: 'a1', versionNumber: 1 },
      { index: 1, versionId, versionNumber },
    ])
    const items = state.items.map((item) => {
      const record = records.find((row) => row.id === item.compositionId)
      if (!record) throw new Error('成片记录缺失')
      const view = compositionView(record, item)
      return [
        view.compositionId,
        view.status,
        view.output.durationSeconds,
        view.staleSegments.map((s) => [s.index, s.composedVersionId, s.activeVersionId]),
      ]
    })
    return { current: state.currentCompositionId, items }
  }
  const clips = input.clips.map((seconds, i) => {
    const override = i === 0 ? (input.first ?? {}) : i === 1 ? (input.second ?? {}) : {}
    return probe(seconds, seconds * 30, { fps: 30, ...override })
  })
  const inputsAccepted = validateCompositionInputs(clips).ok
  if (!inputsAccepted || !input.output) return { inputsAccepted }
  const output = probe(...input.output, input.streams)
  return { ...compositionTimingOf(clips), accepted: validateCompositionOutput(output, clips).ok }
})
