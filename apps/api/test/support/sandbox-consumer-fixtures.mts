import { createHash } from 'node:crypto'
import { buildSoundSnapshot } from '../../src/sound/plan.ts'

export type ConsumerSoundPlan = ReturnType<typeof buildSoundSnapshot>['snapshot']

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function distModuleUrl(path: string): string {
  return new URL(`../../dist/${path}`, import.meta.url).href
}

export function consumerSoundPlan(externalBytes?: Buffer): ConsumerSoundPlan {
  return buildSoundSnapshot({
    editorRevision: 0,
    timeline: {
      assetId: 'asset-source',
      versionId: 'version-source',
      name: '合成口播',
      fileName: 'source.mp4',
      sha256: 'a'.repeat(64),
      byteSize: 2048,
      width: 320,
      height: 180,
      fps: 30,
      frameCount: 60,
      durationSeconds: 2,
    },
    profile: 'natural',
    mutedShots: [],
    externalSounds:
      externalBytes === undefined
        ? []
        : [
            {
              actionId: 'act-0-1',
              assetId: 'asset-sfx',
              versionId: 'version-sfx',
              fileName: 'external.wav',
              contentType: 'audio/wav',
              sha256: sha256Hex(externalBytes),
              byteSize: externalBytes.length,
              source: '合成外部音效库',
              license: 'CC-BY-4.0',
              author: '测试作者',
            },
          ],
  }).snapshot
}
