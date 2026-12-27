import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveTestDockerContext } from '../support/container.mts'

test('macOS 始终固定本机 Colima 测试上下文', () => {
  assert.equal(resolveTestDockerContext('darwin', 'default'), 'colima-optisensus')
})

test('Windows 使用 Docker CLI 当前本机上下文而不是硬编码 default', () => {
  assert.equal(resolveTestDockerContext('win32', 'desktop-linux\r\n'), 'desktop-linux')
  assert.equal(resolveTestDockerContext('win32', 'default'), 'default')
  assert.equal(resolveTestDockerContext('win32', undefined), 'default')
})

test('Docker 上下文名称拒绝参数注入和越界值', () => {
  for (const context of ['-remote', 'host;rm', 'x'.repeat(65)]) {
    assert.throws(() => resolveTestDockerContext('win32', context))
  }
})
