import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { TestContext } from 'node:test'
import {
  validateFrameSampleJobRequestV31,
  type FrameSampleJobRequestV31,
  type ExecutionV31,
} from '../src/mp-003-contract.ts'
import { normalizedForValidation } from './support/mp-003-simulator-grants.mts'
import { startPlatformGateway } from './support/platform-gateway.mts'
import type { ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { bundle } from './hypit-sample-fixture.mts'

type SampleWorkerState = {
  loseFirstReceipt: boolean
  lookupUnavailable: boolean
  orders: Map<string, string>
  jobs: Map<string, ExecutionV31>
}

async function receiveJob(
  request: IncomingMessage,
  platform: string,
  executionId: string,
  orders: Map<string, string>,
): Promise<ExecutionV31> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  const job = JSON.parse(Buffer.concat(chunks).toString()) as FrameSampleJobRequestV31
  assert.deepEqual(validateFrameSampleJobRequestV31(normalizedForValidation(job, true)), [])
  const { writeGrant, readGrants } = job.transfer
  assert.equal(new URL(writeGrant.url).origin, platform)
  const bytes = bundle([0, 1000, 2000])
  const uploaded = await fetch(writeGrant.url, {
    method: 'PUT',
    headers: { 'Content-Type': writeGrant.contentType },
    body: new Uint8Array(bytes),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  assert.ok(uploaded.ok)
  const { writeId } = (await uploaded.json()) as { writeId: string }
  orders.set(job.idempotencyKey, executionId)
  return {
    executionId,
    usageId: 'usage-' + executionId,
    assetVersionId: job.assetVersionId,
    status: 'succeeded',
    progress: 100,
    output: {
      format: 'frame-bundle',
      contentType: 'application/octet-stream',
      objectVersion: writeId,
      sourceObjectVersions: [readGrants[0].objectVersion],
      durationPts: 3000,
      timeBaseNumerator: 1,
      timeBaseDenominator: 1000,
      byteSize: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
  }
}

function answerLookup(req: IncomingMessage, res: ServerResponse, state: SampleWorkerState) {
  let body = ''
  req.setEncoding('utf8')
  req.on('data', (chunk: string) => {
    body += chunk
  })
  req.on('end', () => {
    const { idempotencyKey } = JSON.parse(body) as { idempotencyKey: string }
    if (state.lookupUnavailable) {
      state.lookupUnavailable = false
      res.writeHead(503).end('{}')
      return
    }
    const found = state.jobs.get(state.orders.get(idempotencyKey) ?? '')
    res.writeHead(found ? 200 : 204).end(JSON.stringify(found))
  })
}

function acceptSampleJob(
  t: TestContext,
  platform: string,
  req: IncomingMessage,
  res: ServerResponse,
  state: SampleWorkerState,
) {
  const id = 'hypit-' + (state.jobs.size + 1)
  void receiveJob(req, platform, id, state.orders)
    .then((job) => {
      state.jobs.set(id, job)
      if (state.loseFirstReceipt) {
        state.loseFirstReceipt = false
        state.lookupUnavailable = true
        res.writeHead(503).end('{}')
        return
      }
      res.writeHead(202).end(JSON.stringify({ executionId: id }))
    })
    .catch((error: unknown) => {
      t.diagnostic(String(error))
      res.writeHead(400).end('{}')
    })
}

function sampleWorkerHandler(t: TestContext, platform: string, state: SampleWorkerState) {
  return (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'POST' && req.url === '/v3/executions/lookup') {
      answerLookup(req, res, state)
      return
    }
    if (req.method === 'POST' && req.url === '/v3/media/jobs') {
      acceptSampleJob(t, platform, req, res, state)
      return
    }
    const job = state.jobs.get(req.url?.split('/').at(-1) ?? '')
    res.writeHead(job ? 200 : 404).end(JSON.stringify(job ?? {}))
  }
}

export async function installSampleWorker(
  t: TestContext,
  env: ApiHttpTestEnvironment,
  extraEnv: Record<string, string>,
) {
  assert.ok(env.simulator && env.modelsSimulator)
  const state: SampleWorkerState = {
    loseFirstReceipt: true,
    lookupUnavailable: false,
    orders: new Map(),
    jobs: new Map(),
  }
  const server = createServer(sampleWorkerHandler(t, env.platform.url, state))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const gateway = await startPlatformGateway({
    routes: [
      { prefix: '/v3/media/probe', target: env.simulator.url },
      { prefix: '/v3/', target: 'http://127.0.0.1:' + address.port },
      ...['/v1/models/', '/v1/speech/', '/v1/usage/'].map((prefix) => ({
        prefix,
        target: env.modelsSimulator!.url,
      })),
    ],
    fallback: env.platform.url,
  })
  t.after(() => gateway.close())
  extraEnv.TC_PLATFORM_BASE_URL = gateway.url
  await env.restart()
  return state.jobs
}
