import { secretValuesOf } from '../integration/safety.mts'
import type { UploadedAsset } from './business.mts'
import type { RecoveryEnvironment } from './context.mts'
import type { SyntheticClip, SyntheticJpeg } from './media-fixtures.mts'
import { callerOfScope } from './api-helpers.mts'
import type { FixtureScope, DrillOptions, DrillState } from './state.mts'

function emptyClip(): SyntheticClip {
  return { path: '', bytes: Buffer.alloc(0), sha256: '', fileName: '' }
}

function emptyJpeg(): SyntheticJpeg {
  return { path: '', bytes: Buffer.alloc(0), sha256: '', fileName: '', width: 320, height: 180 }
}

function emptySourceVersion(): UploadedAsset {
  return {
    asset: {},
    version: {},
    reference: null,
    versionId: '',
    sha256: '',
    byteSize: 0,
    fileName: '',
    contentType: 'video/mp4',
  }
}

export function fixtureScopeOf(env: RecoveryEnvironment): FixtureScope {
  const scope =
    env.state.scopes.find((item) => item.identityKey === 'multi' && item.workbench === 'cy') ??
    env.state.scopes[0]
  if (scope === undefined) throw new Error('缺少合成工作台范围')
  return scope
}

export function buildInitialState(
  options: DrillOptions,
  env: RecoveryEnvironment,
  fixtureScope: FixtureScope,
): DrillState {
  return {
    options,
    env,
    timeline: [],
    checks: [],
    phases: {},
    secretList: secretValuesOf(env.secrets, env.runtimeSecrets, env.rotatedKey).filter(
      (value) => value.length >= 4,
    ),
    scope: fixtureScope,
    caller: callerOfScope(fixtureScope),
    // Placeholder until login; overwritten before use.
    session: { baseUrl: '', cookie: '' },
    biz: { baseUrl: '', cookie: '', workspaceId: '', workbench: '', projectId: '' },
    media: {
      clipV1: emptyClip(),
      clipV2: emptyClip(),
      clipMissing: emptyClip(),
      outputJpeg: emptyJpeg(),
    },
    source: {
      assetId: '',
      v1: emptySourceVersion(),
      v2: emptySourceVersion(),
    },
    mapping: {
      version: 'qa-rec-mapping-v1',
      timeBaseNumerator: 1,
      timeBaseDenominator: 1,
      frameIndex: 0,
      frameStartPts: 0,
      frameEndPts: 1,
    },
    requestPoint: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 1 },
    sourceReadinessEnvelope: {},
    ids: {},
    probe: {},
    display: {},
    storage: {},
    failure: undefined,
  }
}
