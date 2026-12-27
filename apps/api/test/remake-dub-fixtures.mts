import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { sha256Hex } from '../src/popost/canonical.ts'
import type { RemakePlanSnapshot } from '../src/remake-plan/types.ts'
import type { RemakePlanRenderer } from '../src/remake-plan/renderer.service.ts'

type Dependencies = ConstructorParameters<typeof RemakePlanRenderer>
type DubMedia = { snapshot: RemakePlanSnapshot; normalized: { path: string }; repPngPath: string }

function recordedAssets({ snapshot, repPngPath, normalized }: DubMedia, wavPath: string) {
  let references = 0
  const assets: Pick<Dependencies[0]['assets'], 'callerOf' | 'downloadInput'> = {
    callerOf: () => ({ ownerNamespace: 'n', actorId: 'u' }),
    downloadInput: async (_: unknown, versionId: string) => {
      if (versionId === snapshot.sourceVersionId) references++
      const [path, contentType] =
        versionId === 'take'
          ? ([wavPath, 'audio/wav'] as const)
          : versionId === 'av_rep_v1'
            ? ([repPngPath, 'image/png'] as const)
            : ([normalized.path, 'video/mp4'] as const)
      const bytes = await readFile(path)
      return {
        bytes,
        version: {
          versionId,
          fileName: versionId,
          retentionClass: 'test',
          createdAt: '2026-01-01T00:00:00Z',
          graceUntil: '2026-01-02T00:00:00Z',
          retentionUntil: '2026-01-03T00:00:00Z',
          status: 'ready',
          contentType,
          byteSize: bytes.length,
          sha256: sha256Hex(bytes),
        },
      }
    },
  }
  return { assets, referenceCount: () => references }
}

export async function renderRecorded(media: DubMedia, wavPath: string) {
  const { snapshot, normalized } = media
  const { RemakePlanRenderer } = (await import(
    new URL('../dist/remake-plan/renderer.service.js', import.meta.url).href
  )) as typeof import('../src/remake-plan/renderer.service.js')
  const { assets, referenceCount } = recordedAssets(media, wavPath)
  const unexpected = (): never => assert.fail('recordings at zero reference volume must not call the gateway')
  const speech: Pick<Dependencies[1], 'dubGateway'> = {
    dubGateway: () => ({
      model: {
        listCapabilities: unexpected,
        submitInvocation: unexpected,
        lookupInvocation: unexpected,
        getInvocation: unexpected,
        cancelInvocation: unexpected,
        getUsageDetail: unexpected,
      },
      trace: 'test',
    }),
  }
  // Only the asset and dub ports are used for an all-recorded render.
  const platform: Pick<Dependencies[0], 'assets'> = { assets: assets as Dependencies[0]['assets'] }
  const renderer = new RemakePlanRenderer(platform as Dependencies[0], speech as Dependencies[1])
  const result = await renderer.render(await recordedJob(snapshot, normalized.path))
  return { result, references: referenceCount() }
}

async function recordedJob(
  snapshot: RemakePlanSnapshot,
  path: string,
): Promise<Parameters<RemakePlanRenderer['render']>[0]> {
  return {
    runId: 'dub',
    kind: 'export',
    engine: 'self',
    actor: { ownerNamespace: 'n', userId: 'u' },
    scope: {
      ownerNamespace: 'n',
      userId: 'u',
      projectId: 'p',
      workspaceId: 'w',
      workbench: 'ic',
      role: 'member',
      canWrite: true,
    },
    snapshotDigest: 'a'.repeat(64),
    planDigest: 'b'.repeat(64),
    voiceAudit: null,
    speechEvidence: null,
    snapshot: {
      ...snapshot,
      sourceSha256: sha256Hex(await readFile(path)),
      audio: {
        sound: 'dub',
        volume: 0,
        voice: { enabled: false, profileKey: null, voice: null, parameters: {} },
        recordings: ['take', 'take', 'take'],
        dub: {
          mode: 'compatible',
          scene: 'Audio',
          align: false,
          vadProfile: null,
          separationProfile: null,
        },
      },
    },
  }
}

export function assertRecordedAudio(ffmpegPath: string, moviePath: string) {
  const pcm = execFileSync(ffmpegPath, ['-v', 'error', '-i', moviePath, '-ac', '1', '-f', 's16le', '-'], {
    timeout: 8000,
  })
  for (const start of [12000, 60000, 108000]) {
    const power = (hz: number) => {
      let x = 0,
        y = 0
      for (let i = 0; i < 4800; i++) {
        const sample = pcm.readInt16LE(2 * (start + i))
        x += sample * Math.sin((2 * Math.PI * hz * i) / 48000)
        y += sample * Math.cos((2 * Math.PI * hz * i) / 48000)
      }
      return Math.hypot(x, y) / 2400
    }
    assert.ok(power(880) > 1500)
    assert.ok(power(440) < 30)
  }
}
