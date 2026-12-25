type Row = Record<string, unknown>

type AnimationSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const DIGEST = '3'.repeat(64)

function snapshotRow(seed: AnimationSeed): Row {
  const snapshotId = `project-animation-${seed.label}-cy-0`
  const templateHash = '4'.repeat(64)
  return {
    id: snapshotId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    snapshotDigest: DIGEST,
    snapshotJson: {
      formatVersion: 1,
      recipe: { id: 'card-motion', version: 1 },
      engine: 'chromium-static',
      renderTemplate: { id: 'card', version: 1 },
      effect: 'motion-bar',
      title: '合成动画标题',
      font: { family: 'Noto Sans CJK SC' },
      audio: { mode: 'silent' },
      input: {
        path: 'input/source.png',
        kind: 'image',
        asset: {
          assetId: `asset-${seed.label}-cy`,
          versionId: `av-${seed.label}-cy-1`,
          name: '合成图片',
          kind: 'image',
          contentType: 'image/png',
          fileName: 'source.png',
          sha256: '2'.repeat(64),
          byteSize: 24,
        },
      },
      timeline: { width: 320, height: 180, fps: 10, frames: 5, durationSeconds: 0.5 },
      timeoutMs: 45_000,
      template: {
        templateId: `tpl-animation-${seed.label}-cy`,
        version: 1,
        name: '合成动画模板',
        kind: 'editing-style',
        snapshotHash: templateHash,
        snapshot: {
          format: 'optisensus.animation-template@1',
          recipe: { id: 'card-motion', version: 1 },
          effect: 'motion-bar',
          title: '合成动画标题',
          font: { family: 'Noto Sans CJK SC' },
          audio: { mode: 'silent' },
        },
      },
    },
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function renderRow(seed: AnimationSeed): Row {
  const snapshotId = `project-animation-${seed.label}-cy-0`
  return {
    id: `project-animation-${seed.label}-cy-render-0`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    snapshotId,
    snapshotDigest: DIGEST,
    mode: 'preview',
    recipeDigest: '5'.repeat(64),
    outputVersionId: `av-animation-${seed.label}-cy-preview`,
    outputSha256: '6'.repeat(64),
    outputBytes: BigInt(64),
    fileName: 'animation-preview.mp4',
    resultJson: {
      manifest: { format: 'optisensus.render-manifest@1', ok: true },
      verification: { ok: true },
    },
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

export function animationFixtureRows(seed: AnimationSeed): {
  projectAnimationSnapshots: Row[]
  projectAnimationRenders: Row[]
} {
  return {
    projectAnimationSnapshots: [snapshotRow(seed)],
    projectAnimationRenders: [renderRow(seed)],
  }
}
