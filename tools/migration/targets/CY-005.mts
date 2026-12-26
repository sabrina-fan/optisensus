import { runAdapter } from '../adapter.mts'
import type {
  ProposalContent,
  ProposalRecord,
  ReferenceInterval,
} from '../../../apps/api/src/reference-proposals/types.ts'
import {
  bindingKeyOf,
  checkIntervalAgainstDuration,
  planFrames,
} from '../../../apps/api/src/reference-proposals/interval.ts'
import { defaultLayoutContent, LAYOUT_OPTIONS } from '../../../apps/api/src/reference-proposals/layouts.ts'
import { syntheticState } from '../../../apps/api/src/reference-proposals/policy.ts'

const { proposalView } = await import('../../../apps/api/src/reference-views.ts')
const { layoutProposalRecord } = await import('../../../apps/api/src/reference-http-records.ts')
const scope = { workspaceId: 'test', ownerNamespace: 'owner', workbench: 'cy', projectId: 'garden' } as const
const probe = {
  assetVersionId: 'v1',
  sourceObjectVersion: 'v1',
  width: 640,
  height: 360,
  codedWidth: 640,
  codedHeight: 360,
  rotation: 0,
  firstPts: 0,
  durationPts: 90,
  timeBaseNumerator: 1,
  timeBaseDenominator: 30,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
} as const

function proposalStatus(versionId: string) {
  const source = {
    assetId: 'cuts',
    versionId: 'v1',
    objectVersion: 'v1',
    sha256: 'a'.repeat(64),
    byteSize: 320,
    contentType: 'video/mp4',
    fileName: 'cuts.mp4',
    name: 'cuts',
    durationSeconds: '3',
  }
  const interval = { startSeconds: 0.2, endSeconds: 2.8 }
  const content: ProposalContent = {
    title: '地图',
    summary: '山路',
    layoutKey: 'atlas-route',
    palette: ['#fff', '#000'],
    typography: '黑体',
    motionNotes: ['推进'],
    citations: [{ frameIndex: 0, note: '起点' }],
  }
  const proposal: ProposalRecord = {
    id: 'proposal',
    scope,
    kind: 'reference',
    analysisId: 'analysis',
    bindingKey: bindingKeyOf(source, interval),
    requestKey: 'test',
    source: { kind: 'reference', analysisId: 'analysis', source, interval, frames: [] },
    profileKey: 'offline',
    invocation: { status: 'not_invoked' },
    content,
    originalContent: content,
    history: [],
    revision: 1,
    editedByUserId: null,
    createdByUserId: 'test',
    createdAt: '',
    updatedAt: '',
  }
  const current = { ...source, versionId, objectVersion: versionId }
  const view = proposalView(proposal, {
    ...syntheticState(scope),
    kind: 'reference',
    detail: { analysisId: 'analysis', source: current, interval },
    bindingKey: bindingKeyOf(current, interval),
    activeProposalId: proposal.id,
  })
  return { matches: view.matchesCurrentSource, active: view.isActive }
}

await runAdapter((input: ReferenceInterval | { layouts: true } | { currentVersion: string }) => {
  if ('currentVersion' in input) return proposalStatus(input.currentVersion)
  if ('layouts' in input) {
    const proposals = LAYOUT_OPTIONS.map((option) =>
      layoutProposalRecord({
        scope,
        userId: 'test',
        requestKey: option.key,
        content: defaultLayoutContent(option),
      }),
    )
    return {
      multiple: new Set(proposals.map((p) => p.content.layoutKey)).size > 1,
      noReference: proposals.every(
        (p) =>
          p.analysisId === null &&
          p.source.kind === 'no-reference' &&
          proposalView(p, syntheticState(scope)).matchesCurrentSource === true,
      ),
    }
  }
  const error = checkIntervalAgainstDuration(probe, input)
  return error?.code ?? planFrames(probe, input).map((frame) => frame.requestedSeconds)
})
