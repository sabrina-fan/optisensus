import { policyFingerprintOf } from './policy-fingerprint.ts'
import type { PreviewCacheEntry } from './asset-preview-cache.ts'
import type { PreviewRecipe } from './asset-preview-recipe.ts'
import { previewRecipeFor } from './asset-preview-recipe.ts'
import { MP003_V3_CONTRACT, type ProbeResultV3 } from './mp-003-contract.ts'
import { previewGeometryOf } from './mp-003-preview.ts'

export type PreviewPolicyScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId: string
  readonly userId: string
  readonly role: string
  readonly canWrite: boolean
}

export type PreviewPolicySource = {
  readonly platformVersionId: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
}

export function previewPolicyFingerprint(input: {
  readonly scope: PreviewPolicyScope
  readonly source: PreviewPolicySource
  readonly recipe: PreviewRecipe
  readonly probe: ProbeResultV3
}): string {
  return policyFingerprintOf({
    schema: { cache: 'preview-proxy-v2', entrySchema: 1 },
    scope: input.scope,
    media: input.source,
    recipe: input.recipe,
    timeGranularity: {
      unit: 'pts',
      contract: MP003_V3_CONTRACT.version,
      fps: input.recipe.fps,
      fit: input.recipe.fit,
    },
    authorizationBoundary: {
      action: 'ensure_asset_preview',
      state: 'active',
      authorized: input.scope.canWrite,
      role: input.scope.role,
    },
    sourceProbe: input.probe,
  })
}

function sameRecipe(left: PreviewRecipe, right: PreviewRecipe): boolean {
  return (
    left.id === right.id &&
    left.width === right.width &&
    left.height === right.height &&
    left.fps === right.fps &&
    left.fit === right.fit &&
    left.maxBytes === right.maxBytes
  )
}

export function currentPreviewRecipe(entry: PreviewCacheEntry, maxBytes: number): PreviewRecipe | null {
  const geometry = previewGeometryOf(entry.sourceProbe)
  if (!geometry.ok) return null
  return previewRecipeFor(entry.sourceProbe, geometry, maxBytes)
}

export function previewEntryMatchesPolicy(input: {
  readonly scope: PreviewPolicyScope
  readonly source: PreviewPolicySource
  readonly maxBytes: number
  readonly entry: PreviewCacheEntry
}): boolean {
  const { entry } = input
  if (entry.sourceVersionId !== input.source.platformVersionId) return false
  if (entry.policyFingerprint === undefined) return false
  const expected = currentPreviewRecipe(entry, input.maxBytes)
  if (expected === null) return false
  if (entry.recipeId !== expected.id || !sameRecipe(entry.recipe, expected)) return false
  const fingerprint = previewPolicyFingerprint({
    scope: input.scope,
    source: input.source,
    recipe: expected,
    probe: entry.sourceProbe,
  })
  return entry.policyFingerprint === fingerprint
}
