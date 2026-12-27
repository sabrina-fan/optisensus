import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import type { TestContext } from 'node:test'
import { NestFactory } from '@nestjs/core'
import type { Type } from '@nestjs/common'
import type { PopostPlatformService } from '../../src/popost/platform.service.ts'
import type { PopostSpeechService } from '../../src/popost/speech.service.ts'
import type { PopostHttpScope } from '../../src/popost/types.ts'
import type { DubRequest } from '../../src/popost/dub-gateway.ts'
import { planVoiceScenes } from '../../src/popost/voice-plan.ts'
import { mixAudio } from '../../src/popost/video-encode.ts'
import { studio, decode, verifyClock } from '../mp-vad-mix-fixture.mts'
import { voiceFixture } from '../popost-dub-media-fixtures.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import { loop, profile } from './qa-runtime-mediakit-loop.mts'
import { vadVendor } from './mp-vad-edges-vendor.mts'

// Nest providers must use the same decorated class tokens as the compiled application.
async function token(path: string, name: string) {
  const module: unknown = await import(new URL('../../dist/' + path + '.js', import.meta.url).href)
  assert.ok(module && typeof module === 'object')
  const value: unknown = Reflect.get(module, name)
  assert.ok(typeof value === 'function' && value.prototype)
  return value as Type<unknown>
}
type Runtime = Awaited<ReturnType<typeof loop>>
async function upload(r: Runtime, path: string) {
  const { version, sha256 } = await uploadNewAsset(r.ctx, r.group, r.project, {
    fileName: 'edge.wav',
    bytes: await readFile(path),
    contentType: 'audio/wav',
    name: '合成语音边界',
    category: 'audio',
    purpose: 'source',
  })
  return { assetVersionId: version.versionId, digest: sha256, mediaType: 'audio/wav' }
}

async function services(t: TestContext, r: Runtime) {
  const app = await NestFactory.createApplicationContext(await token('app.module', 'AppModule'), {
    logger: false,
    abortOnError: false,
  })
  t.after(() => app.close())
  const speech = app.get<PopostSpeechService>(await token('popost/speech.service', 'PopostSpeechService'))
  const platform = app.get<PopostPlatformService>(
    await token('popost/platform.service', 'PopostPlatformService'),
  )
  const scope: PopostHttpScope = {
    workspaceId: r.group.workspaceId,
    workbench: 'ic',
    ownerNamespace: r.group.namespace,
    projectId: r.project.id,
    userId: r.group.account.userId,
    role: 'member',
    canWrite: r.project.canWrite,
  }
  return { speech, platform, scope }
}

export async function edges(t: TestContext) {
  const vendor = await vadVendor(t)
  const r = await loop(t, vendor.origin, vendor.secret)
  vendor.connect(r.origin)
  const { speech, platform, scope } = await services(t, r)
  const room = await studio(t)
  const recording = await upload(r, room.marker)
  const caller = platform.callerOf(scope)
  const settings = {
    mode: 'compatible',
    align: false,
    scene: 'Audio',
    vadProfile: profile('detect-voice-activity'),
    separationProfile: null,
  } as const
  async function request(path: string): Promise<DubRequest> {
    const sample = await upload(r, path)
    return {
      ...speech.dubGateway(scope),
      scope,
      sample,
      trackVersion: sample.assetVersionId + ':a:0',
      durationMs: 6000,
      automatic: false,
      volume: 80,
      settings,
      hasAudio: true,
    }
  }
  async function render(req: DubRequest) {
    const ctx = { ...room.ctx, deadline: Date.now() + 45000 }
    const { input } = voiceFixture(room.workDir, ctx, new Map())
    input.spec.dub = { ...settings, volume: 80, sourceVersionId: req.sample.assetVersionId }
    input.spec.scenes[0]!.audioVersionId = recording.assetVersionId
    const { scenes, totalFrames } = await planVoiceScenes({ ...input, platform, speech, scope, caller })
    assert.equal(totalFrames, 180)
    const dub = scenes[0]!.dub
    assert.ok(dub?.bed && dub.audit.vad)
    const path = await mixAudio({ voices: scenes, ctx, workDir: room.workDir }, '6')
    verifyClock(path, 48000, 2)
    return { audit: dub.audit.vad, bed: decode(dub.bed), mix: decode(path) }
  }
  return { r, caller, vendor, room, request, render }
}

export type Edges = Awaited<ReturnType<typeof edges>>
