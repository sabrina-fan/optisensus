import type { RemakeShot } from '../src/remake-plan/types.ts'

export function makeShot(index: number, overrides: Partial<RemakeShot> = {}): RemakeShot {
  const startFrame = index * 30
  const endFrame = startFrame + 30
  return {
    index,
    startFrame,
    endFrame,
    frames: 30,
    transition: index === 0 ? 'cut' : 'dissolve',
    transitionFrames: index === 0 ? 0 : 8,
    direction: 'left',
    camera: 'fixed',
    amount: 100,
    cameraKeys: [
      [0, 0, 0, 1, 0],
      [29, 0, 0, 1, 0],
    ],
    objectKeys: [
      [0, 0, 0, 1, 0],
      [29, 0, 0, 1, 0],
    ],
    mediaKeys: null,
    activity: Array.from({ length: 30 }, () => 0.1),
    flashes: [],
    color: '#102030',
    palette: ['#102030', '#f0f0f0'],
    confidence: 0.92,
    ocrText: [],
    ocrBlocked: null,
    source: {
      kind: 'reference',
      referenceId: 'rr_1',
      assetId: 'asset_ref',
      sourceVersionId: 'av_ref_v1',
      sourceObjectVersion: 'av_ref_v1',
      sha256: '1'.repeat(64),
      startFrame,
      endFrame,
    },
    replacement: null,
    heading: `镜头 ${index + 1}`,
    body: '',
    hideText: false,
    review: {
      status: 'pending',
      note: null,
      confirmedVersion: null,
      confirmedShotDigest: null,
      reviewedByUserId: null,
      reviewedAt: null,
    },
    ...overrides,
  }
}
