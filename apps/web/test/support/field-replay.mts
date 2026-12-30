import assert from 'node:assert/strict'

export function assertFieldReplay(
  previous: unknown,
  expected: unknown,
  observations: Record<string, unknown>,
) {
  assert.notDeepEqual(previous, expected, '新旧值必须可区分')
  assert.ok(Object.keys(observations).length, '缺少实测值')
  for (const [step, value] of Object.entries(observations)) assert.deepEqual(value, expected, step)
}
