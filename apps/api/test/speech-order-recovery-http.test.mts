import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { test } from 'node:test'
import {
  activeHarness as harness,
  configureSpeechBudget,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'
import { synthesisApi, synthesisBody, synthesisOf } from './support/mp-006-test-support.mts'

useBudgetHarness()

const path = '/v1/speech/syntheses'
function lostReceiptProxy() {
  const calls: string[] = []
  let original = ''
  // 本地模拟器仍只支持提交和按号读。截留首次 202，在只读查单时返回同一份旧单。
  const proxy = createServer((req, res) => {
    const route = req.url ?? '/'
    calls.push(req.method + ' ' + route)
    if (route === path + '/lookup') {
      req.resume()
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(original)
      return
    }
    const upstream = request(
      harness.simulator.url + route,
      { method: req.method, headers: req.headers },
      (reply) => {
        if (route === path && reply.statusCode === 202) {
          reply.setEncoding('utf8')
          reply.on('data', (chunk: string) => {
            original += chunk
          })
          reply.on('end', () => res.destroy())
          return
        }
        res.writeHead(reply.statusCode ?? 502, reply.headers)
        reply.pipe(res)
      },
    )
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  return { proxy, calls, hasReceipt: () => original.length > 0 }
}

test('合成已受理丢回执，撤权重启只读补账，再次重启只按原号查单', async (t) => {
  const sc = await harness.newScenario('ic')
  await configureSpeechBudget(sc, 'speech.synthesize', false)
  const { proxy, calls, hasReceipt } = lostReceiptProxy()
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  t.after(async () => {
    proxy.closeAllConnections()
    await proxy[Symbol.asyncDispose]()
  })
  const address = proxy.address()
  assert.ok(address && typeof address === 'object')
  harness.setEnv({ TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + address.port })
  await harness.restart()
  const post = () => synthesisApi(harness, sc, '', { method: 'POST', body: synthesisBody('lost-synthesis') })
  const lost = await post()
  assert.equal(lost.status, 503, lost.text)
  assert.ok(hasReceipt())
  const before = await summary(sc)
  assert.equal(before.reservations[0]?.status, 'reserved')
  assert.equal(before.reservations[0]?.usageId, null)
  harness.simulator.setAuthorization(sc.group.namespace, 'synthesis-default', 'revoked', null)
  await harness.restart()
  const start = calls.length
  const recovered = synthesisOf(await post(), 202)
  assert.ok(recovered.usageId)
  await harness.restart()
  assert.equal(synthesisOf(await post(), 202).synthesisId, recovered.synthesisId)
  assert.equal(calls.filter((c) => c === 'POST ' + path).length, 1)
  assert.deepEqual(
    calls.slice(start).filter((c) => c.includes('/v1/speech/') || c.includes('/v1/models/')),
    ['POST ' + path + '/lookup', 'GET ' + path + '/' + recovered.synthesisId],
  )
  const after = await summary(sc)
  assert.equal(after.reservations.length, 1)
  assert.equal(after.reservations[0]?.id, before.reservations[0]?.id)
  assert.equal(after.reservations[0]?.usageId, recovered.usageId)
  assert.equal(after.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(after.totals.settledAmount, 80)
})
