import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { test } from 'node:test'
import {
  generationBody,
  generationResponseOf,
  type GenerationResponse,
} from './support/mp-005-generation-flow.mts'
import { projectModelsPath, startModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { seedLProfiles } from './support/mp-005-l-fixtures.mts'

type AgentProbe = {
  readonly url: string
  readonly hits: string[]
  close: () => Promise<void>
}

async function startAgentProbe(): Promise<AgentProbe> {
  const hits: string[] = []
  const server: Server = createServer((request, response) => {
    hits.push(`${request.method ?? 'GET'} ${request.url ?? '/'}`)
    response.writeHead(503, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ status: 'error', code: 'AGENT_DISABLED' }))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    url: `http://127.0.0.1:${address.port}`,
    hits,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

function disabledAgentEnv(agentUrl: string): Record<string, string> {
  return {
    OPTISENSUS_AGENT_BASE_URL: agentUrl,
    OPTISENSUS_AGENT_RUNTIME_URL: agentUrl,
    OPTISENSUS_AGENT_EVALUATION_EXPORT_ENABLED: 'true',
    OPTISENSUS_AGENT_EVALUATION_LANGFUSE_BASE_URL: agentUrl,
    AGENT_BASE_URL: agentUrl,
    SCRM_BASE_URL: agentUrl,
    SCRM_AGENT_URL: agentUrl,
    MASTRA_BASE_URL: agentUrl,
    LANGFUSE_BASE_URL: agentUrl,
  }
}

type WorkbenchCase = {
  readonly workbench: 'ic' | 'cy' | 'jm'
  readonly scenario: ModelScenario
  readonly projectId: string
}

async function prepareWorkbenchCases(
  harness: Awaited<ReturnType<typeof startModelHarness>>,
): Promise<WorkbenchCase[]> {
  const cases: WorkbenchCase[] = []
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const scenario = await harness.newScenario(workbench)
    seedLProfiles(harness.simulator, scenario.group.namespace)
    const project = await harness.createProject(scenario, `同名工程-${workbench}`)
    cases.push({ workbench, scenario, projectId: project.id })
  }
  return cases
}

function assertDirectGeneration(response: GenerationResponse, workbench: string): void {
  assert.equal(response.replayed, false)
  assert.equal(response.invocation.status, 'succeeded')
  assert.equal(response.invocation.purpose, 'media.generate')
  assert.equal(response.invocation.profileKey, 'image-default')
  assert.equal(response.invocation.provider, 'http')
  assert.equal(response.invocation.modelId, 'vendor-l-image-v1')
  assert.equal(response.invocation.error, null)
  assert.equal(response.generation?.kind, 'image')
  assert.equal(response.generation?.artifacts.length, 1)
  assert.equal(response.registered.length, 1)
  assert.equal(response.registered[0]?.assetName, `生成图片 1`)
  assert.ok(response.registered[0]?.assetId.startsWith('ast_'), `${workbench} 生成产物应登记素材`)
}

async function submitDirectGeneration(
  harness: Awaited<ReturnType<typeof startModelHarness>>,
  item: WorkbenchCase,
): Promise<void> {
  const requestsBefore = harness.simulator.requests.length
  const operationsBefore = harness.simulator.operations.length
  const ratios = { ic: '16:9', cy: '1:1', jm: '9:16' } as const
  const response = await harness.request(projectModelsPath(item.scenario, item.projectId, '/generate'), {
    method: 'POST',
    body: generationBody(`qa-shared-agent-${item.workbench}-1`, {
      count: 1,
      aspectRatio: ratios[item.workbench],
    }),
    cookie: item.scenario.group.account.cookie,
  })
  assert.equal(response.status, 202, `生成失败: ${response.text}\n${harness.output()}`)
  const body = generationResponseOf(response, 202)
  assertDirectGeneration(body, item.workbench)
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
  const added = harness.simulator.requests.slice(requestsBefore)
  assert.ok(
    added.some((record) => record.method === 'POST' && record.path === '/v1/models/invocations'),
    `${item.workbench} 固定流程应直接向 MP-005 网关提交调用`,
  )
}

test('禁用 Agent 后 IC/CY/JM 固定流程仍直接调用 MP-005 模型网关', { timeout: 120000 }, async () => {
  const agentProbe = await startAgentProbe()
  const harness = await startModelHarness()
  try {
    const cases = await prepareWorkbenchCases(harness)
    harness.setEnv(disabledAgentEnv(agentProbe.url))
    await harness.restart()
    for (const item of cases) await submitDirectGeneration(harness, item)
    assert.deepEqual(agentProbe.hits, [], '固定流程不得访问 Agent 或 SCRM 端点')
    assert.equal(harness.simulator.operations.length, cases.length)
  } finally {
    await harness.close().catch(() => undefined)
    await agentProbe.close().catch(() => undefined)
  }
})
