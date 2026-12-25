import { restartAllServices, tokenProbeVersion } from './api-helpers.mts'
import { readinessEnvelope, readinessInner } from './frame-helpers.mts'
import { providerToken } from './provider.mts'
import { check, type DrillState } from './state.mts'

async function verifyDualKeyOverlap(state: DrillState, versionId: string) {
  const oldToken = providerToken(state.env, state.caller, { key: 'old' })
  const oldProbe = await tokenProbeVersion(state, oldToken, versionId)
  check(state, '轮换前旧主密钥访问平台成功', oldProbe.status === 200, JSON.stringify(oldProbe))
  const rotatedToken = providerToken(state.env, state.caller, { key: 'rotated' })
  const rotatedProbe = await tokenProbeVersion(state, rotatedToken, versionId)
  check(
    state,
    '双密钥重叠期新轮换密钥访问平台成功',
    rotatedProbe.status === 200,
    JSON.stringify(rotatedProbe),
  )
  const expiredProbe = await tokenProbeVersion(
    state,
    providerToken(state.env, state.caller, { key: 'rotated', ttlSeconds: -10 }),
    versionId,
  )
  check(state, '过期服务令牌被平台拒绝', expiredProbe.status === 401, JSON.stringify(expiredProbe))
  return { oldProbe, rotatedProbe, expiredProbe }
}

async function verifyTokenReplay(state: DrillState, versionId: string) {
  const replayToken = providerToken(state.env, state.caller, { key: 'old' })
  const replayFirst = await tokenProbeVersion(state, replayToken, versionId)
  const replaySecond = await tokenProbeVersion(state, replayToken, versionId)
  check(
    state,
    '服务令牌重放被平台拒绝',
    replayFirst.status === 200 && replaySecond.status === 401,
    `first=${replayFirst.status} second=${JSON.stringify(replaySecond)}`,
  )
  return { replayFirst, replaySecond }
}

async function switchBusinessToRotated(state: DrillState, versionId: string) {
  state.env.authMode = 'rotated'
  await restartAllServices(state, 'rotation', '业务服务切换轮换密钥')
  const readiness = await readinessEnvelope(state, {
    kind: 'version',
    assetId: state.source.assetId,
    versionId: state.source.v2.versionId,
    mapping: state.mapping,
    requestPoint: state.requestPoint,
  })
  check(
    state,
    '业务使用轮换密钥仍可完成源就绪探测',
    readinessInner(readiness).state === 'locatable',
    JSON.stringify(readinessInner(readiness)).slice(0, 300),
  )
  const oldStillValid = await tokenProbeVersion(
    state,
    providerToken(state.env, state.caller, { key: 'old' }),
    versionId,
  )
  const rotatedStillValid = await tokenProbeVersion(
    state,
    providerToken(state.env, state.caller, { key: 'rotated' }),
    versionId,
  )
  check(
    state,
    '业务切换轮换密钥后重叠期旧新密钥均可用',
    oldStillValid.status === 200 && rotatedStillValid.status === 200,
    `old=${oldStillValid.status} rotated=${rotatedStillValid.status}`,
  )
  return { oldStillValid, rotatedStillValid }
}

export async function phaseCredentialRotation(state: DrillState): Promise<void> {
  const versionId = state.source.v2.versionId
  const { oldProbe, rotatedProbe, expiredProbe } = await verifyDualKeyOverlap(state, versionId)
  const { replayFirst, replaySecond } = await verifyTokenReplay(state, versionId)
  const { oldStillValid, rotatedStillValid } = await switchBusinessToRotated(state, versionId)
  state.phases.rotation = {
    status: 'ok',
    overlapOld: oldProbe.status,
    overlapRotated: rotatedProbe.status,
    expired: expiredProbe.status,
    replayFirst: replayFirst.status,
    replaySecond: replaySecond.status,
    businessSwitchedToRotated: true,
    overlapAfterSwitch: { old: oldStillValid.status, rotated: rotatedStillValid.status },
  }
}
