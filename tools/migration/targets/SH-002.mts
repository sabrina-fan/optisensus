import { runAdapter } from '../adapter.mts'
import { access, namespaces, statusOf, table, type Bench } from '../workbench-fixture.mts'
import type { AssetDatabaseService } from '../../../apps/api/src/asset-database.service.ts'

const { AssetKernel } = await import('../../../apps/api/src/asset-kernel.ts')
const { issueReadGrant } = await import('../../../apps/api/src/asset-grant.ops.ts')
const { replaceAsset } = await import('../../../apps/api/src/asset-reference-replace.ops.ts')
const { assetStoreOperations } = await import('../../../apps/api/src/asset-store-assets.ts')
const { referenceStoreOperations } = await import('../../../apps/api/src/asset-store-references.ts')
const { mapPreviewToSource } = await import('../../../apps/api/src/asset-preview-map.ts')

function map(seconds: string) {
  const clock = { timeBaseNumerator: 1, timeBaseDenominator: 1000 }
  const result = mapPreviewToSource(
    {
      ...clock,
      assetVersionId: 'v1',
      sourceObjectVersion: 'o1',
      width: 1280,
      height: 720,
      codedWidth: 1280,
      codedHeight: 720,
      rotation: 0,
      firstPts: 0,
      durationPts: 4000,
      frameRateNumerator: 25,
      frameRateDenominator: 1,
      endConfirmed: true,
      hasAudio: false,
      videoCodec: 'h264',
      formatName: 'mp4',
    },
    { ...clock, durationPts: 3000 },
    seconds,
  )
  if (result.ok) return { pts: result.mapping.selection.point.pts }
  return { code: result.code, gap: result.gap ? [result.gap.startSeconds, result.gap.endSeconds] : null }
}
function assets(ownerNamespace: string) {
  const foreign = Object.values(namespaces).find((value) => value !== ownerNamespace)
  const scope = { workspaceId: 'ws', ownerNamespace }
  const base = { ...scope, sha256: 'a'.repeat(64) }
  const client = {
    asset: table([
      { ...scope, id: 'local', projectId: 'p', status: 'active', currentVersionLinkId: 'new' },
      { ...scope, id: 'private', projectId: 'q', status: 'active' },
    ]),
    $transaction: (run: (client: object) => Promise<unknown>) => run(client),
    assetReference: table([
      {
        ...scope,
        id: 'r',
        projectId: 'p',
        assetId: 'local',
        versionLinkId: 'old',
        platformVersionId: 'v1',
        holderId: 'ref:r',
        state: 'active',
      },
    ]),
    assetVersionLink: table([
      { ...base, assetId: 'local', id: 'old', platformVersionId: 'v1', versionNumber: 1 },
      { ...base, assetId: 'local', id: 'new', platformVersionId: 'v2', versionNumber: 2 },
      { ...base, assetId: 'copy', platformVersionId: 'duplicate' },
      { ...base, assetId: 'local', ownerNamespace: foreign, platformVersionId: 'foreign' },
      { ...base, assetId: 'private', platformVersionId: 'private-v' },
    ]),
  } as unknown as Parameters<typeof assetStoreOperations>[0]
  return { ...assetStoreOperations(client), ...referenceStoreOperations(client) }
}
type Input =
  | { seconds: string }
  | { workbench: Bench; replace: { candidateVersionId: string; expectedCurrentVersionId: string } }
  | { workbench: Bench; asset: string; version: string; purpose: 'preview' | 'transfer' }
await runAdapter(async (input: Input) => {
  if ('seconds' in input) return map(input.seconds)
  const { workbench } = input
  const ownerNamespace = namespaces[workbench]
  const route = { workbench, workspaceId: 'ws', projectId: 'p', cookieHeader: undefined }
  const { identity, database } = access('replace' in input ? 'member' : 'viewer', [
    { ...route, id: 'p', version: 1, ownerNamespace },
  ])
  const store = assets(ownerNamespace)
  const kernel = new AssetKernel(identity, database, {
    store: () => store,
  } as unknown as AssetDatabaseService)
  const grants: string[][] = []
  const holds: string[][] = []
  const hold = (action: string) => (_caller: unknown, versionId: string, holder: string) => {
    holds.push([action, versionId, holder])
    return Promise.resolve()
  }
  Object.assign(kernel, {
    platformFor: () => ({
      acquireHold: hold('acquire'),
      releaseHold: hold('release'),
      issueReadGrant(caller: { ownerNamespace: string }, versionId: string, use: string) {
        grants.push([caller.ownerNamespace, versionId, use])
        return {
          url: 'https://example.invalid/read',
          method: 'GET',
          expiresAt: '2030-01-01T00:00:00Z',
          purpose: use,
          versionId,
        }
      },
    }),
  })
  if ('replace' in input) {
    const status = await statusOf(replaceAsset(kernel, route, 'local', input.replace), [
      'ASSET_REPLACE_CONFLICT',
      'ASSET_CANDIDATE_FORBIDDEN',
    ])
    const reference = await store.referenceFor('p', 'local', 'ws', ownerNamespace)
    return { status, version: reference?.platformVersionId, holds }
  }
  const { asset, version, purpose } = input
  const status = await statusOf(issueReadGrant(kernel, route, asset, version, { purpose }), [
    'ASSET_VERSION_FORBIDDEN',
    'ASSET_FORBIDDEN',
  ])
  return { status, grants }
})
