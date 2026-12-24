import { createHash } from 'node:crypto'
import type { UploadedAsset } from './assets-http-flow.mts'
import type {
  RemakeFrameView,
  RemakeHarness,
  RemakeReferenceView,
  RemakeScenario,
} from './remake-http-harness-types.mts'
import { referenceOf } from './remake-http-harness-assertions.mts'

export function probeRequests(h: RemakeHarness) {
  return h.simulator.requests.filter((entry) => entry.path === '/v3/media/probe')
}

export function frameSubmissions(h: RemakeHarness) {
  return h.simulator.requests.filter((entry) => entry.path === '/v2/media/frame-jobs')
}

export function frameOutput(
  frame: RemakeFrameView,
  sourceVersionId: string,
  overrides: Record<string, unknown> = {},
  omit: readonly string[] = [],
): Record<string, unknown> {
  const selection = frame.selection as {
    point: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  }
  const output: Record<string, unknown> = {
    byteSize: 128,
    sha256: createHash('sha256').update(`${frame.executionId}:${frame.intentKey}`).digest('hex'),
    contentType: 'image/png',
    actual: selection.point,
    sourceObjectVersion: sourceVersionId,
    objectVersion: `out-${frame.executionId}`,
    width: 1920,
    height: 1080,
    ...overrides,
  }
  for (const key of omit) delete output[key]
  return output
}

export async function importFreshReference(
  h: RemakeHarness,
  sc: RemakeScenario,
  seed: number,
): Promise<{ uploaded: UploadedAsset; reference: RemakeReferenceView }> {
  const uploaded = await h.uploadVideo(sc, { seed })
  const imported = await h.importReference(sc, {
    assetId: uploaded.asset.id,
    versionId: uploaded.version.versionId,
  })
  return { uploaded, reference: referenceOf(imported, 201) }
}

export type FreshReference = {
  uploaded: UploadedAsset
  reference: RemakeReferenceView
}
