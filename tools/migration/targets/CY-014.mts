import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAdapter } from '../adapter.mts'
import { CyCc0CacheStore } from '../../../apps/api/src/cy-cc0/store.ts'
import { CyCc0CatalogSynchronizer } from '../../../apps/api/src/cy-cc0/synchronizer.ts'
import { audio, memoryRepository, mixedSource } from '../../../apps/api/test/support/cy-cc0-sources.mts'
import { buildSoundSnapshot } from '../../../apps/api/src/sound/plan.ts'
import { compareDecodedAudio } from '../../../apps/api/src/sound/verify.ts'
import { mixSound } from '../../../apps/api/src/sound/mix.ts'
import { SoundError } from '../../../apps/api/src/sound/errors.ts'
import type { SoundProfile } from '../../../apps/api/src/sound/types.ts'

type Input = {
  profile: SoundProfile
  mutedShots?: number[]
  voiceSamples?: number
  license?: string
  inspect?: 'cues' | 'compare' | 'external'
}

const timeline = {
  assetId: 'video',
  versionId: 'v1',
  name: '合成双镜',
  fileName: 'demo.mp4',
  sha256: 'a'.repeat(64),
  byteSize: 4096,
  width: 320,
  height: 180,
  fps: 30,
  frameCount: 60,
  durationSeconds: 2,
}

function soundsFor(license?: string) {
  return license === undefined
    ? []
    : [
        {
          actionId: 'act-0-1',
          assetId: 'tap',
          versionId: 'v1',
          fileName: 'tap.wav',
          contentType: 'audio/wav',
          sha256: 'b'.repeat(64),
          byteSize: 512,
          source: '合成音源',
          author: 'QA',
          license,
        },
      ]
}

function compareVoices(
  { plan, voice, externalTracks }: Parameters<typeof mixSound>[0],
  externalSounds: ReturnType<typeof soundsFor>,
  { mixed, analysis }: Pick<ReturnType<typeof mixSound>, 'mixed' | 'analysis'>,
) {
  const original = buildSoundSnapshot({
    editorRevision: 0,
    timeline,
    profile: plan.profile,
    mutedShots: [],
    externalSounds,
  }).snapshot
  const left = mixSound({ plan: original, voice, externalTracks }).mixed
  const { identical, diffLocalized, dominantShot, samplesCompared } = compareDecodedAudio({
    left,
    right: mixed,
    shots: plan.shots,
    fps: timeline.fps,
    sampleRate: analysis.sampleRate,
  })
  return { identical, diffLocalized, dominantShot, samplesCompared }
}

type Catalog = 'refresh' | 'rateLimit' | 'offline'

async function syncCatalog(mode: Catalog) {
  const root = await mkdtemp(join(tmpdir(), 'migration-cc0-'))
  try {
    const repository = memoryRepository()
    let limited = mode === 'offline'
    const { fetcher } = mixedSource(() => limited)
    const requests: URL[] = []
    let now = new Date('2026-12-01T00:00:00Z')
    const catalog = new CyCc0CatalogSynchronizer({
      mode: 'fixture',
      cache: new CyCc0CacheStore(root),
      repository,
      source: {
        get(url) {
          requests.push(new URL(url))
          return fetcher.get(url)
        },
      },
      probeAudio: async (bytes) => {
        if (!bytes.equals(audio)) throw new Error('合成音效不匹配')
        return { durationSeconds: 0.01 }
      },
      now: () => now,
    })
    const first = await catalog.sync()
    const previous = requests.length
    now = new Date('2026-12-07T23:59:59Z')
    if (first.state === 'ready') await catalog.sync()
    const cacheRequests = first.state === 'ready' ? requests.length - previous : null
    limited = mode !== 'refresh'
    const next = await catalog.sync({ force: true })
    const words = requests.flatMap((url) => url.searchParams.getAll('keys'))
    return {
      fixture: next.fixture,
      onlineEnabled: next.onlineEnabled,
      terms: [...new Set(words)].sort(),
      states: [first.state, next.state],
      rejected: first.rejectedCount,
      entries: repository.entries.map((item) => [
        item.pageUrl,
        item.author,
        item.license,
        item.format,
        item.kinds,
      ]),
      writes: repository.replacements,
      cacheRequests,
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function inspectMix(input: Input) {
  const { profile, mutedShots = [], voiceSamples = 96000, license } = input
  const externalSounds = soundsFor(license)
  try {
    const { snapshot: plan } = buildSoundSnapshot({
      editorRevision: 1,
      timeline,
      profile,
      mutedShots,
      externalSounds,
    })
    const voice = Float32Array.from(
      { length: voiceSamples * 2 },
      (_, i) => 0.2 * Math.sin((Math.floor(i / 2) * Math.PI) / 100),
    )
    const externalTracks = new Map(
      externalSounds.map(({ actionId }) => [actionId, voice.slice(0, 4800)] as const),
    )
    const { analysis, shots, mixed } = mixSound({ plan, voice, externalTracks })
    if (input.inspect === 'compare')
      return compareVoices({ plan, voice, externalTracks }, externalSounds, { mixed, analysis })
    if (input.inspect === 'external')
      return analysis.cues
        .filter((cue) => !cue.builtin)
        .map(({ source, license, frame, renderedSamples }) => ({
          source,
          license,
          frame,
          rendered: renderedSamples > 0,
        }))
    if (input.inspect === 'cues')
      return analysis.cues.map(({ frame, sampleStart, gainDb }) =>
        profile === 'soft' ? [frame, sampleStart, gainDb] : [frame, sampleStart],
      )
    return {
      foley: shots.map((s) => s.foley.present),
      music: shots.map((s) => s.music.present),
      voice: shots.map((s) => s.voice.present),
      musicSamples: analysis.music.samples,
      mixedSamples: mixed.length / 2,
      voiceSamples: analysis.voiceSamples,
    }
  } catch (error) {
    if (
      error instanceof SoundError &&
      (error.code === 'SOUND_LICENSE_REJECTED' || error.code === 'SOUND_VOICE_MISSING')
    )
      return { error: error.code }
    throw error
  }
}

await runAdapter((input: Input | { catalog: Catalog }) =>
  'catalog' in input ? syncCatalog(input.catalog) : inspectMix(input),
)
