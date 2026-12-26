import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

const logModuleUrl = new URL('../dist/observability-log.js', import.meta.url).href
const { logStructured } = (await import(logModuleUrl)) as typeof import('../src/observability-log.js')

function loggedFields(t: TestContext, fields: Record<string, unknown>) {
  const lines: string[] = []
  t.mock.method(console, 'log', (line: string) => lines.push(line))
  logStructured('info', 'task.completed', fields)
  assert.equal(lines.length, 1)
  const [line] = lines
  assert.ok(line)
  return JSON.parse(line) as Record<string, unknown>
}

test('成片日志保留精确 byteSize 及嵌套的安全整数上下界', (t) => {
  const sizes = [{ byteSize: 0 }, { byteSize: Number.MAX_SAFE_INTEGER }]
  const logged = loggedFields(t, { byteSize: 321, outputs: sizes })
  assert.equal(logged.byteSize, 321)
  assert.deepEqual(logged.outputs, sizes)
})

test('byteSize 不接受负数、非安全整数、非数值或原始素材', (t) => {
  const invalid = [
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    NaN,
    Infinity,
    -Infinity,
    '321',
    true,
    null,
    321n,
    { byteSize: 123 },
    [1, 2],
    Buffer.from('demo'),
    new Uint8Array([42]),
    new ArrayBuffer(4),
  ]
  const logged = loggedFields(t, { outputs: invalid.map((byteSize) => ({ byteSize })) })
  assert.deepEqual(
    logged.outputs,
    invalid.map(() => ({})),
  )
})

test('大小元数据不放行相似键、敏感父级或同级素材与凭据', (t) => {
  const logged = loggedFields(t, {
    result: {
      byteSize: 16,
      ByteSize: 1,
      bytesize: 2,
      byteSizes: 3,
      rawByteSize: 4,
      bytes: [1, 2],
      buffer: Buffer.from('demo'),
      token: 'demo',
      prompt: 'demo',
      payload: { byteSize: 8 },
      snapshot: [{ byteSize: 7 }],
    },
  })
  assert.deepEqual(logged.result, { byteSize: 16 })
})
