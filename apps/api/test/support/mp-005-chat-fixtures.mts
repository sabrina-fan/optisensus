import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import { invocationOf, submitBody } from './mp-005-test-support.mts'
import { activeHarness as h } from './budgeted-call-http-fixtures.mts'
import type { ModelScenario } from './mp-005-harness.mts'

export function syntheticModes(options: { nativeTools: boolean; jsonSchema: boolean; promptJson: boolean }) {
  return {
    api: 'chat.completions',
    strictJsonSchema: true,
    ...options,
    evidence: '本机模拟',
    limitations: '仅合成样例',
  }
}

export function assistantReceipts(scenario: () => ModelScenario) {
  async function fixture(output: unknown) {
    const { simulator: sim } = h
    const base = await h.api(scenario(), '/invocations', {
      method: 'POST',
      body: submitBody('fixture-' + sim.requests.length, { profileKey: 'canvas-update' }),
    })
    sim.overrideNext(202, {
      invocation: { ...invocationOf(base, 202), status: 'succeeded', output },
      traceId: 'trace-ica-fixture',
      contractVersion: SIM005_VERSION,
      replayed: false,
    })
    return sim.requests.length
  }
  function posts(start: number) {
    const { simulator: sim } = h
    return sim.requests
      .slice(start)
      .filter((r) => r.body)
      .map(
        (r) =>
          r.body as {
            expectedModel: unknown
            input: {
              tools?: unknown
              responseFormat?: { type: string }
              messages: { role: string; content: string }[]
            }
          },
      )
  }
  return { fixture, posts }
}
