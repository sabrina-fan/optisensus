import { errorCodeOf, providerLookup } from './provider.mts'
import type { CreatedJob, DrillState } from './state.mts'
import { check } from './state.mts'
import { recordOf, stringOf } from './values.mts'

export async function verifyLookupVersions(state: DrillState, job: CreatedJob): Promise<void> {
  for (const version of ['v1', 'v2'] as const) {
    const found = await providerLookup({
      env: state.env,
      caller: state.caller,
      version,
      idempotencyKey: job.intentKey,
      traceId: `qa-rec-trace-lookup-${version}`,
    })
    const executionId = stringOf(recordOf(found.json)?.executionId)
    check(
      state,
      `兼容版本 ${version} 可回查 J1 执行`,
      found.status === 200 && executionId === state.ids.executionJ1,
      `status=${found.status} execution=${String(executionId)}`,
    )
  }
  const v3FrameLookup = await providerLookup({
    env: state.env,
    caller: state.caller,
    version: 'v3',
    idempotencyKey: job.intentKey,
    traceId: 'qa-rec-trace-lookup-v3-frame',
  })
  check(
    state,
    'v3 契约按设计不接受 media.frame 查询',
    v3FrameLookup.status === 400 && errorCodeOf(v3FrameLookup) === 'INVALID_REQUEST',
    `status=${v3FrameLookup.status} code=${errorCodeOf(v3FrameLookup) ?? ''}`,
  )
}

export async function verifyLookupMissing(state: DrillState): Promise<void> {
  const v1 = await providerLookup({
    env: state.env,
    caller: state.caller,
    version: 'v1',
    idempotencyKey: `qa-rec-missing-${state.env.runId}`,
    traceId: 'qa-rec-trace-lookup-missing-v1',
  })
  const v2 = await providerLookup({
    env: state.env,
    caller: state.caller,
    version: 'v2',
    idempotencyKey: `qa-rec-missing-${state.env.runId}`,
    traceId: 'qa-rec-trace-lookup-missing-v2',
  })
  check(
    state,
    '兼容版本查无执行时返回约定状态',
    v1.status === 404 && v2.status === 204,
    `v1=${v1.status} v2=${v2.status}`,
  )
}
