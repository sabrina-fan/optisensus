import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { after } from 'node:test'
import { startGenerationFixture } from './mp-005-generation-flow.mts'
import { seedVisualProfile } from './ic-010-generation-profiles.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from './mp-005-test-support.mts'
import { runBody } from './canvas-assistant-suite.mts'
import { modelRequests, modelSubmitBody } from './script-video-http-model-helpers.mts'
import {
  apiCall,
  assistantPath,
  createAssistantCanvas,
  createGrant,
  runAssistant,
  openAssistantCanvas,
  confirmChange,
  undoChange,
} from './canvas-assistant-http.mts'

export async function startImageProposals() {
  const fx = await startGenerationFixture()
  after(() => fx.close())
  const { harness: h, sc, ns } = fx
  const sim = h.simulator
  const projectId = fx.projectA.id
  const profileKey = 'assistant-chat'
  const prompt = '  第一镜，风吹过树梢。\n第二镜，窗边一只鸟。  '
  seedLProfile(sim, ns, { profileKey, modelId: 'assistant-chat-v1' })
  const image = seedVisualProfile(sim, ns, 'image')
  const generated = () => modelRequests(sim).filter((r) => modelSubmitBody(r)?.purpose === 'media.generate')
  const imageArgs = { prompt, sourceNodeIds: [] as string[], title: '清晨', count: 2 }
  async function proposal(
    name: string,
    args: unknown,
    key: string,
    target?: { id: string; version: number; allowed: string[] },
    context = { sc, projectId },
  ) {
    const { sc: scenario } = context
    const { id, version } = target ?? (await createAssistantCanvas(h, scenario))
    const { grant, response } = await createGrant(h, scenario, id, {
      allowedTools: [name],
      allowedNodeIds: target?.allowed ?? ['text-1'],
    })
    assert.doesNotMatch(response.text, /"token":/u)
    const stub = await h.api(scenario, '/invocations', {
      method: 'POST',
      body: submitBody('stub-' + key, { profileKey }),
    })
    sim.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-gen',
      replayed: false,
      invocation: {
        ...invocationOf(stub, 202),
        output: { text: '', toolCalls: [{ name, id: 'gen-call', arguments: args }] },
      },
    })
    const result = await runAssistant(h, scenario, id, {
      ...runBody(grant.id, profileKey),
      idempotencyKey: key,
    })
    const post = (verb: string, body: unknown) =>
      apiCall(h, scenario, assistantPath(scenario.group, id, '/media/' + verb), { method: 'POST', body })
    return {
      id,
      grant,
      result,
      open: () => openAssistantCanvas(h, scenario, id),
      decide: (options: Record<string, unknown>) =>
        post('confirm', { turnKey: key, projectId: context.projectId, expectedVersion: version, ...options }),
      reject: () => post('reject', { turnKey: key }),
      apply: (changeId: string) => confirmChange(h, scenario, id, changeId),
      undo: (changeId: string) => undoChange(h, scenario, id, changeId),
    }
  }
  return { fx, h, sc, ns, sim, projectId, profileKey, prompt, image, generated, imageArgs, proposal }
}
