import { test, expect } from 'vitest'
import * as fc from 'fast-check'
import { catalog, gate, type Row } from '../migration/contracts.mts'

test('严格验收须非空且全部匹配，选定编号只核对该编号', async () => {
  const [first, second] = catalog()
  if (!first || !second) throw new Error('缺少样例编号')
  const rows = fc.array(
    fc.record({
      task: fc.constantFrom(first, second),
      state: fc.constantFrom('matched', 'pending', 'empty', 'drift', 'waiting', 'failed'),
    }),
    { maxLength: 20 },
  )
  await fc.assert(
    fc.property(rows, fc.constantFrom(undefined, first.id, second.id, 'missing'), (entries, id) => {
      const input: Row[] = entries.map(({ task, state }) => ({ ...task, state, source: undefined, count: 1 }))
      const relevant = input.filter((row) => id === undefined || row.id === id)
      const verify = () => gate(input, id)
      if (relevant.length && relevant.every((row) => row.state === 'matched')) expect(verify).not.toThrow()
      else expect(verify).toThrow(/样例对照未通过|未找到编号/)
    }),
    { seed: 37003, numRuns: 300 },
  )
})

test('MP-003 合成执行器只允许契约状态，终态忽略迟到消息', async () => {
  const { execution } = await import('./execution.machine.mts')
  const { createActor } = await import('xstate')
  const { readFileSync } = await import('node:fs')
  const states: string[] = JSON.parse(readFileSync('contracts/mp-003/openapi.json', 'utf8')).components
    .schemas.Execution.properties.status.enum
  const v3States: string[] = JSON.parse(readFileSync('contracts/mp-003-v3/openapi.json', 'utf8')).components
    .schemas.Execution.properties.status.enum
  expect(Object.keys(execution.states).sort()).toEqual(states.toSorted())
  expect(v3States.toSorted()).toEqual(states.toSorted())
  await fc.assert(
    fc.property(
      fc.array(fc.constantFrom('start', 'cancel', 'complete', 'fail', 'duplicate'), { maxLength: 20 }),
      (events) => {
        const actor = createActor(execution).start()
        let expected = 'queued'
        for (const type of events) {
          actor.send({ type })
          if (expected === 'queued' && type === 'start') expected = 'running'
          else if (['queued', 'running'].includes(expected) && type === 'cancel') expected = 'cancelled'
          else if (expected === 'running' && type === 'complete') expected = 'succeeded'
          else if (expected === 'running' && type === 'fail') expected = 'failed'
          expect(actor.getSnapshot().value).toBe(expected)
        }
        actor.stop()
      },
    ),
    { seed: 37004, numRuns: 250 },
  )
})
