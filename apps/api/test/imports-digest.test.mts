import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseImportArchive } from '../src/imports/index.ts'
import {
  cyArchive,
  cyData,
  icArchive,
  icImageBytes,
  icManifest,
  icVideoBytes,
  jmArchive,
  jmTask,
  IC_IMAGE_PATH,
  IC_VIDEO_PATH,
} from './support/imports-archive-fixtures.mts'
import { buildZip } from './support/imports-zip-builder.mts'

function parse(bytes: Buffer, workbench: 'ic' | 'cy' | 'jm') {
  return parseImportArchive(bytes, { workbench, fileName: `${workbench}.zip` })
}

test('InfiniteCanvas 账号与凭据变化不改变来源摘要和版本', () => {
  const base = parse(icArchive(), 'ic')
  const changedManifest = icManifest()
  const icProjects = changedManifest.projects as { project: Record<string, unknown> }[]
  const icProject = icProjects[0]?.project
  assert.ok(icProject)
  icProject.chatSessions = [
    {
      id: 'session-1',
      title: '本地对话',
      codexThreadId: 'different-account-value',
      apiKey: 'different-credential-value',
    },
  ]
  const changed = parse(
    buildZip([
      { name: 'projects.json', data: JSON.stringify(changedManifest) },
      { name: IC_IMAGE_PATH, data: icImageBytes() },
      { name: IC_VIDEO_PATH, data: icVideoBytes() },
    ]),
    'ic',
  )
  assert.equal(changed.projects[0]?.sourceDigest, base.projects[0]?.sourceDigest)
  assert.equal(changed.projects[0]?.sourceVersion, base.projects[0]?.sourceVersion)
})

test('CY·Studio 账号与凭据变化不改变来源摘要和版本', () => {
  const base = parse(cyArchive(), 'cy')
  const changed = parse(
    cyArchive({
      data: {
        ...cyData(),
        account: 'changed-account',
        serviceToken: 'changed-credential',
      },
    }),
    'cy',
  )
  assert.equal(changed.projects[0]?.sourceDigest, base.projects[0]?.sourceDigest)
  assert.equal(changed.projects[0]?.sourceVersion, base.projects[0]?.sourceVersion)
})

test('即梦账号与凭据变化不改变来源摘要和版本', () => {
  const base = parse(jmArchive(), 'jm')
  const changed = parse(
    jmArchive({
      task: jmTask({
        jimeng_account: 'changed-account',
        serviceToken: 'changed-credential',
      }),
    }),
    'jm',
  )
  assert.equal(changed.projects[0]?.sourceDigest, base.projects[0]?.sourceDigest)
  assert.equal(changed.projects[0]?.sourceVersion, base.projects[0]?.sourceVersion)
})
