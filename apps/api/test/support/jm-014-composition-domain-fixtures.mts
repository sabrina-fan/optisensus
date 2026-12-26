import assert from 'node:assert/strict'
import type { CompositionClipProbe } from '../../src/jm/composition-validation.ts'
import { JmError, jmFailureStatus } from '../../src/jm/errors.ts'
import type { JmFinalCompositionRecord, JmFinalCompositionSource } from '../../src/jm/composition-types.ts'

export function clip(overrides: Partial<CompositionClipProbe> = {}): CompositionClipProbe {
  return {
    videoStartSeconds: 0,
    audioStartSeconds: 0,
    containerDurationSeconds: 4,
    audioDurationSeconds: 4,
    durationSeconds: 4,
    width: 720,
    height: 1280,
    fps: 24,
    frameCount: 96,
    hasVideo: true,
    hasAudio: true,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    audioCodec: 'aac',
    audioSampleRate: 44100,
    audioChannels: 1,
    ...overrides,
  }
}

export function output(overrides: Partial<CompositionClipProbe> = {}): CompositionClipProbe {
  return clip({
    containerDurationSeconds: 8,
    audioDurationSeconds: 8,
    durationSeconds: 8,
    frameCount: 192,
    ...overrides,
  })
}

export function throwsJm(action: () => unknown, code: string, status: number): void {
  assert.throws(action, (error: unknown) => {
    assert.ok(error instanceof JmError, `应抛出 JmError，实际 ${String(error)}`)
    assert.equal(error.code, code)
    assert.equal(jmFailureStatus(error.code), status)
    assert.ok(error.message.length > 0)
    return true
  })
}

export function source(index: number, versionId: string, versionNumber: number): JmFinalCompositionSource {
  return {
    index,
    versionId,
    versionNumber,
    fileName: `片段${index + 1}.mp4`,
    contentType: 'video/mp4',
    byteSize: 56403,
    sha256: 'a'.repeat(64),
    durationSeconds: index === 1 ? 6 : 4,
    width: 720,
    height: 1280,
    fps: 24,
    frameCount: index === 1 ? 144 : 96,
    hasAudio: true,
  }
}

export function record(
  id: string,
  versionNumber: number,
  sources: readonly JmFinalCompositionSource[],
): JmFinalCompositionRecord {
  return {
    id,
    taskId: 'jmt_task',
    workspaceId: 'ws_scope',
    ownerNamespace: 'ns_scope',
    workbench: 'jm',
    projectId: 'prj_scope',
    versionNumber,
    sourceSegments: [...sources],
    fileName: `即梦成片-jmt_task-v${versionNumber}.mp4`,
    contentType: 'video/mp4',
    byteSize: 206037,
    sha256: 'b'.repeat(64),
    durationSeconds: 8,
    width: 720,
    height: 1280,
    fps: 24,
    frameCount: 192,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    audioCodec: 'aac',
    audioChannels: 1,
    audioSampleRate: 44100,
    platformVersionId: `av_out_${versionNumber}`,
    holderId: `jm-final:${id}`,
    assetId: `ast_${id}`,
    assetLinkId: `alv_${id}`,
    assetName: `即梦成片 v${versionNumber}`,
    archiveId: `arc_${id}`,
    archiveItemId: `dit_${id}`,
    archiveKey: `jm-final-${id}`,
    archiveDate: '2026-12-25',
    archiveManifestSha256: 'c'.repeat(64),
    licenseProvider: 'jimeng',
    licenseAuthorized: true,
    watermarkErase: false,
    createdByUserId: 'user_scope',
    createdAt: '2026-12-25T01:02:03.000Z',
    updatedAt: '2026-12-25T01:02:03.000Z',
  }
}
