import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseScriptText } from '../src/script-video/index.ts'

// InfiniteCanvas 0.8.5 script-video/page-0c0ac75aa0d49120.js:1，拆条和时长，静态对照。
test('IC-017 只拆 LF 和 CRLF，保留独立回车及标题后正文的行尾空格', () => {
  const rows = parseScriptText('甲\r乙\r\n---\r\n文案二：丙  \n丁')
  assert.deepEqual(
    rows.map((row) => row.text),
    ['甲\r乙', '丙  \n丁'],
  )
})

test('IC-017 口播和标题按 UTF-16 计长，截断不拆开表情', () => {
  const rows = parseScriptText(
    ['🌙'.repeat(40), '甲'.repeat(17) + '🌙乙', '场景：' + '乙'.repeat(17) + '🌙丙'].join('\n---\n'),
  )
  assert.equal(rows[0]?.spoken, 80)
  assert.equal(rows[0]?.seconds, 16)
  assert.equal(rows[0]?.title, '🌙'.repeat(9))
  assert.equal(rows[1]?.title, '甲'.repeat(17) + '🌙')
  assert.equal(rows[2]?.title, '乙'.repeat(17) + '🌙')
  for (const row of rows) assert.equal(Buffer.from(row.title).toString(), row.title)
})

test('IC-017 角色标签上限按十个单元计，带空格比例行仍属正文，单个表情可作场景名', () => {
  const rows = parseScriptText('🌙🌙🌙🌙🌙🌙：走\n---\n16 : 9\n旁白：走\n---\n场景：🌙\n旁白：你好')
  assert.equal(rows[0]?.spoken, 13)
  assert.equal(rows[1]?.spoken, 2)
  assert.equal(rows[2]?.title, '🌙')
})
