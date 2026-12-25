import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sanitizedEnv } from '../src/index.mts'

function restore(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key]
    return
  }
  process.env[key] = value
}

test('子进程环境保留 Windows Docker 插件目录并移除未授权变量', () => {
  const programFiles = process.env.PROGRAMFILES
  const secret = process.env.OPTISENSUS_TEST_SECRET
  process.env.PROGRAMFILES = 'C:\\Program Files'
  process.env.OPTISENSUS_TEST_SECRET = 'must-not-leak'
  try {
    const env = sanitizedEnv()
    assert.equal(env.PROGRAMFILES, 'C:\\Program Files')
    assert.equal(env.OPTISENSUS_TEST_SECRET, undefined)
  } finally {
    restore('PROGRAMFILES', programFiles)
    restore('OPTISENSUS_TEST_SECRET', secret)
  }
})
