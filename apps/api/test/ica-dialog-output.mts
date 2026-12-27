import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import type { AssistantSuite } from './support/canvas-assistant-suite.mts'
export function dialogOutput({ harness, initial: sc }: AssistantSuite) {
  return async function fixedOutput(output: unknown, status = 'succeeded') {
    const base = await harness.api(sc, '/invocations', {
      method: 'POST',
      body: submitBody('ica-fixed-output-' + harness.simulator.requests.length, {
        profileKey: 'canvas-update',
      }),
    })
    const invocation = invocationOf(base, 202)
    harness.simulator.overrideNext(202, {
      invocation: { ...invocation, status, output, cancelRequested: status === 'cancelled' },
      traceId: 'trace-ica-fixture',
      contractVersion: SIM005_VERSION,
      replayed: false,
    })
    return invocation
  }
}
