import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import { runtime } from './qa-jm-asr-runtime-services.mts'
import { syntheticSpeechWav } from './support/book-studio-fixture.mts'
import { createTranscriptionTask, uploadBenchmark } from './support/jm-004-http-support.mts'

const profileKey = 'jm-asr-wire'
const model = 'qwen-audio-3.1-asr-flash'
const operation = 'speech.transcribe'

// 两段各 1.2 秒的合成音从 0 秒和 6 秒开始，间隔与结尾静音。
function repeatedTone() {
  const wav = syntheticSpeechWav(10)
  const offset = (ms: number) => 44 + ms * 32
  wav.fill(0, offset(1200), offset(6000))
  wav.fill(0, offset(7200))
  return wav
}
const wav = repeatedTone()
type Base = Awaited<ReturnType<typeof runtime>>

// 对标入口只接收视频，使用无损音轨以核对中台实际解码出的 PCM。
function benchmark() {
  return execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'wav',
      '-i',
      'pipe:0',
      '-f',
      'lavfi',
      '-i',
      'color=black:size=64x64:rate=5:duration=10',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-bf',
      '0',
      '-c:a',
      'alac',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { input: wav, timeout: 10000 },
  )
}

function response() {
  return {
    request_id: 'jm-synthetic-asr',
    output: {
      text: '合成詞。合成詞。',
      sentence: [0, 6000].map((begin) => ({
        sentence_end: true,
        begin_time: begin,
        end_time: begin + 1200,
        words: [
          { text: '合成詞', punctuation: '。', begin_time: begin, end_time: begin + 1200, fixed: true },
        ],
      })),
    },
    usage: { input_tokens: 31, output_tokens: 11, total_tokens: 42 },
  }
}

async function vendor(t: TestContext) {
  const secret = randomBytes(24).toString('hex')
  const orders: unknown[] = []
  const server = createServer((req, res) => {
    if (
      req.method !== 'POST' ||
      req.url !== '/api/v1/services/aigc/multimodal-generation/generation' ||
      req.headers['x-dashscope-sse'] !== 'disable' ||
      req.headers.authorization !== 'Bearer ' + secret
    ) {
      res.writeHead(403).end()
      return
    }
    const parts: Buffer[] = []
    req.on('data', (chunk: Buffer) => parts.push(chunk))
    req.on('end', () => {
      try {
        orders.push(JSON.parse(Buffer.concat(parts).toString()))
      } catch {
        res.writeHead(400).end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(response()))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    server.close()
    await once(server, 'close')
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { secret, endpoint: 'http://127.0.0.1:' + address.port, orders }
}

async function publish(base: Base, endpoint: string, secret: string) {
  const provider = 'bailian'
  const credentialAlias = 'jm-asr-local'
  await base.post('credentials', { alias: credentialAlias, provider, mode: 'encrypted', secret }, 201)
  const string = { type: 'string', required: false }
  await base.post(
    'profiles',
    {
      profileKey,
      purpose: operation,
      displayName: '本机合成转写',
      config: {
        modelId: model,
        provider,
        credentialAlias,
        capabilities: [operation],
        parameters: {
          language: string,
          keywords: string,
          prompt: string,
          hotwordWeight: { type: 'integer', required: false },
        },
        providerOptions: { endpoint, timeoutMs: 5000 },
      },
    },
    201,
  )
  await base.post('profiles/' + profileKey + '/publish', {}, 201)
  await base.post('profiles/' + profileKey + '/authorization', { state: 'active' })
}

async function fund({ ctx, group, entitlementId }: Base) {
  assert.ok(entitlementId)
  const base = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/jm/usage'
  const cookie = group.account.cookie
  const unit = 'total_tokens'
  const budget = await ctx.client.request(base + '/budgets', {
    cookie,
    method: 'PUT',
    body: { entitlementId, userId: group.account.userId, model, unit, limitAmount: 1000 },
  })
  assert.equal(budget.status, 200, budget.text)
  const price = await ctx.client.request(base + '/pricing-rules', {
    cookie,
    method: 'POST',
    body: {
      entitlementId,
      taskKind: 'speech',
      model,
      operation,
      terms: [{ unit, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
    },
  })
  assert.equal(price.status, 201, price.text)
}

function summaryOf({ ctx, group }: Base) {
  const base = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/jm/usage'
  const cookie = group.account.cookie
  return async () => {
    const result = await ctx.client.request(base + '/summary', { cookie })
    assert.equal(result.status, 200)
    return result.body as {
      reservations: { id: string }[]
      accounts: { id: string; model: string; unit: string; userId: string }[]
      ledgerEntries: { kind: string }[]
    }
  }
}

export async function setup(t: TestContext, meterOnly = false) {
  const base = await runtime(t, meterOnly)
  const { ctx, group, project } = base
  const { secret, endpoint, orders } = await vendor(t)
  await publish(base, endpoint, secret)
  if (!meterOnly) await fund(base)
  const summary = summaryOf(base)
  const task = await createTranscriptionTask(ctx, group, project)
  const source = await uploadBenchmark(ctx, group, project.id, task.id, benchmark())
  return { base, orders, summary, task, profileKey, model, wav, source }
}
