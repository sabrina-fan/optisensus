import { sample } from '../sample.mts'
import { buildInsertions, insertionAssetKey } from '../../../apps/api/src/manuscript/plan.ts'
import type { ManuscriptAssetRef } from '../../../apps/api/src/manuscript/types.ts'
sample((atSeconds: number) => {
  const asset: ManuscriptAssetRef = {
    assetId: 'ast_bars',
    versionId: 'av_bars_1',
    name: '合成测试图',
    fileName: 'bars.png',
    contentType: 'image/png',
    kind: 'image',
    sha256: 'a'.repeat(64),
    byteSize: 128,
  }
  const { assetId, versionId } = asset
  return buildInsertions(
    { fps: 30, frameCount: 150, durationSeconds: 5 },
    [{ assetId, versionId, atSeconds }],
    new Map([[insertionAssetKey(assetId, versionId), asset]]),
  )[0]?.startFrame
})
