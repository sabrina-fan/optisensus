import assert from 'node:assert/strict'
import { PlatformMediaClient } from '../../src/mp-003-client.ts'
import type { TrimJobRequestV32 } from '../../src/mp-003-contract.ts'

type Submission = { baseUrl: string; token: string; job: TrimJobRequestV32 }

async function submit({ baseUrl, token, job }: Submission) {
  assert.match(baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/u)
  const client = new PlatformMediaClient({ baseUrl, authorization: () => token, timeoutMs: 3000 })
  const receipt = await client.submitJob(job)
  assert.equal(receipt.kind, 'ambiguous')
  process.kill(process.pid, 'SIGKILL')
}

process.once('message', (input: Submission) => {
  void submit(input)
})
