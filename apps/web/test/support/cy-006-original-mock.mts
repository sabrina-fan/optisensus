import { execFileSync } from 'node:child_process'
import type { Page } from '@playwright/test'
import { artifactOf, detailOf } from './edit-approval-model-fixtures.mts'

type AssetRef = { assetId: string; versionId: string; sha256: string }
type Range = { startFrame: number; endFrame: number; startSeconds: number; endSeconds: number }
export type MockPost = { kind: string; body: Record<string, unknown> }
export type MockSeed = {
  long: AssetRef
  short: AssetRef
  snapshot: { snapshotId: string; snapshotDigest: string }
}

function mockClip(): Buffer {
  return execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=10',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330',
      '-t',
      '10',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { timeout: 15000, maxBuffer: 4_000_000 },
  )
}

function originalBinding(item: AssetRef, range?: Range) {
  return {
    version: 1,
    assetId: item.assetId,
    versionId: item.versionId,
    sha256: item.sha256,
    byteSize: 4096,
    timeline: { width: 320, height: 180, fps: 10, frames: 160, durationSeconds: 16 },
    sampleRange: range ?? { startFrame: 0, endFrame: 90, startSeconds: 0, endSeconds: 9 },
  }
}

function mockDetails(snapshot: MockSeed['snapshot'], long: AssetRef, short: AssetRef) {
  const base = detailOf('layouts')
  base.binding.animationSnapshotId = snapshot.snapshotId
  base.binding.animationSnapshotDigest = snapshot.snapshotDigest
  base.animationSnapshotId = snapshot.snapshotId
  base.animationSnapshotDigest = snapshot.snapshotDigest
  base.candidates = base.candidates.map((candidate) =>
    candidate.kind === 'layout'
      ? { ...candidate, boxes: { image: [5, 5, 90, 70], title: [10, 75, 80, 20] } }
      : candidate,
  )
  const shortEdit = structuredClone(base)
  shortEdit.binding.original = originalBinding(short)
  shortEdit.sampleRange = { startSeconds: 0, endSeconds: 9, startFrame: 0, endFrame: 90 }
  const created = structuredClone(base)
  created.binding.original = originalBinding(long, {
    startFrame: 20,
    endFrame: 120,
    startSeconds: 2,
    endSeconds: 12,
  })
  created.sampleRange = { startSeconds: 2, endSeconds: 12, startFrame: 20, endFrame: 120 }
  const sampled = structuredClone(created)
  Object.assign(sampled, { version: 2, stage: 'sample' })
  sampled.sample = artifactOf('sample')
  Object.assign(sampled.sample, {
    width: 320,
    height: 180,
    fps: 10,
    frames: 100,
    durationSeconds: 10,
    flowVersion: 2,
  })
  sampled.sample.playback!.url = '/mock-sample.mp4'
  const final = structuredClone(sampled)
  Object.assign(final, { version: 3, stage: 'final' })
  final.final = artifactOf('final')
  Object.assign(final.final, {
    width: 320,
    height: 180,
    fps: 10,
    frames: 160,
    durationSeconds: 16,
    flowVersion: 3,
  })
  final.final.playback!.url = '/mock-final.mp4'
  return { shortEdit, created, sampled, final }
}

export async function installOriginalMockApi(page: Page, seed: MockSeed, posts: MockPost[]) {
  const views = mockDetails(seed.snapshot, seed.long, seed.short)
  await page.route('**/mock-*.mp4', (route) => route.fulfill({ contentType: 'video/mp4', body: mockClip() }))
  await page.route(/\/api\/workbench\/.*\/edits(?:\/.*)?$/u, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/edits') && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      posts.push({ kind: 'create', body })
      const originalBody = body.original as { assetId: string } | undefined
      return route.fulfill({
        status: 201,
        json: {
          status: 'ok',
          edit: originalBody?.assetId === seed.short.assetId ? views.shortEdit : views.created,
        },
      })
    }
    if (path.endsWith('/approvals')) {
      const body = request.postDataJSON() as Record<string, unknown>
      posts.push({ kind: String(body.stage), body })
      return route.fulfill({
        status: 200,
        json: { status: 'ok', edit: body.stage === 'screenshots' ? views.sampled : views.final },
      })
    }
    return route.continue()
  })
}
