import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
export function verifyApi(expected: string, current: string) {
  assert.equal(
    current.replaceAll('\r\n', '\n'),
    expected.replaceAll('\r\n', '\n'),
    '公共声明变化，请核对调用方及 ADR',
  )
}
export function checkSize(files: Buffer[], limit: number) {
  const size = files.reduce((n, file) => n + gzipSync(file, { level: 9 }).length, 0)
  assert(files.length && size <= limit, '前端 gzip 预算超限或缺少产物 ' + size + ' / ' + limit)
  return size
}
