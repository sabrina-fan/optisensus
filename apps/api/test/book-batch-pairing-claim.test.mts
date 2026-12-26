import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pairBatchFiles } from '../src/books/creation.ts'

function file(id: string, name: string) {
  return { id, name }
}

test('CY-015 显式指定文案后，同名音频不再自动配到同一份', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '甲01.wav'), file('a2', '乙02.wav')],
    scripts: [file('s1', '甲01.txt')],
    choices: [{ audioId: 'a2', scriptId: 's1' }],
  })
  const named = result.rows[0]!
  const chosen = result.rows[1]!
  assert.equal(chosen.script.status, 'matched')
  assert.equal(chosen.script.source, 'explicit')
  assert.equal(chosen.script.fileId, 's1')
  assert.equal(named.script.status, 'none')
  assert.equal(named.script.source, 'auto')
  assert.equal(named.script.fileId, null)
  assert.equal(result.counts.scriptsPaired, 1)
  assert.deepEqual(result.unused.scripts, [])
})

test('CY-015 显式指定截图后，同名音频不再自动配到同一份', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '甲01.wav'), file('a2', '乙02.wav')],
    inserts: [file('i1', '甲01.png')],
    choices: [{ audioId: 'a2', insertId: 'i1' }],
  })
  const named = result.rows[0]!
  const chosen = result.rows[1]!
  assert.equal(chosen.insert.status, 'matched')
  assert.equal(chosen.insert.source, 'explicit')
  assert.equal(chosen.insert.fileId, 'i1')
  assert.equal(named.insert.status, 'none')
  assert.equal(named.insert.source, 'auto')
  assert.equal(named.insert.fileId, null)
  assert.equal(result.counts.insertsPaired, 1)
  assert.deepEqual(result.unused.inserts, [])
})

test('CY-015 一条文案选择不使用后，其余音频按唯一编号配对', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '甲01.wav'), file('a2', '01.wav')],
    scripts: [file('s1', '甲01.txt')],
    choices: [{ audioId: 'a1', scriptId: null }],
  })
  const declined = result.rows[0]!
  const open = result.rows[1]!
  assert.equal(declined.script.status, 'none')
  assert.equal(declined.script.source, 'explicit')
  assert.equal(open.script.status, 'matched')
  assert.equal(open.script.source, 'auto')
  assert.equal(open.script.fileId, 's1')
  assert.equal(result.counts.scriptsPaired, 1)
  assert.deepEqual(result.unused.scripts, [])
})

test('CY-015 一条截图选择不使用后，其余音频按唯一编号配对', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '甲01.wav'), file('a2', '01.wav')],
    inserts: [file('i1', '甲01.png')],
    choices: [{ audioId: 'a1', insertId: null }],
  })
  const declined = result.rows[0]!
  const open = result.rows[1]!
  assert.equal(declined.insert.status, 'none')
  assert.equal(declined.insert.source, 'explicit')
  assert.equal(open.insert.status, 'matched')
  assert.equal(open.insert.source, 'auto')
  assert.equal(open.insert.fileId, 'i1')
  assert.equal(result.counts.insertsPaired, 1)
  assert.deepEqual(result.unused.inserts, [])
})

test('CY-015 拿走歧义文案中的一份后，剩下的唯一文件配给剩下的音频', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '丙01.wav'), file('a2', '丁01.wav')],
    scripts: [file('s1', '丙1.txt'), file('s2', '丁001.txt')],
    choices: [{ audioId: 'a1', scriptId: 's1' }],
  })
  const taken = result.rows[0]!
  const rest = result.rows[1]!
  assert.equal(taken.script.status, 'matched')
  assert.equal(taken.script.source, 'explicit')
  assert.equal(taken.script.fileId, 's1')
  assert.equal(rest.script.status, 'matched')
  assert.equal(rest.script.source, 'auto')
  assert.equal(rest.script.fileId, 's2')
  assert.deepEqual(rest.script.candidates, [])
  assert.equal(result.counts.scriptsPaired, 2)
  assert.deepEqual(result.unused.scripts, [])
})

test('CY-015 已指定文案离开仍歧义的候选，且不改变另一侧截图', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '戊01.wav'), file('a2', '己01.wav'), file('a3', '庚01.wav')],
    scripts: [file('s1', '戊1.txt'), file('s2', '己1.txt'), file('s3', '庚1.txt')],
    inserts: [file('i1', '乙02.png')],
    choices: [{ audioId: 'a1', scriptId: 's1' }],
  })
  assert.equal(result.rows[0]!.script.fileId, 's1')
  assert.equal(result.rows[0]!.script.source, 'explicit')
  for (const row of result.rows.slice(1)) {
    assert.equal(row.script.status, 'ambiguous')
    assert.deepEqual(
      row.script.candidates.map((entry) => entry.id),
      ['s2', 's3'],
    )
  }
  for (const row of result.rows) {
    assert.equal(row.insert.status, 'none')
    assert.equal(row.insert.source, 'auto')
  }
  assert.equal(result.counts.scriptsPaired, 1)
  assert.equal(result.counts.insertsPaired, 0)
  assert.deepEqual(
    result.unused.scripts.map((entry) => entry.id),
    ['s2', 's3'],
  )
  assert.deepEqual(
    result.unused.inserts.map((entry) => entry.id),
    ['i1'],
  )
})

test('CY-015 只放弃文案时，截图仍按同名自动配对并保留编号共享', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '甲01.wav'), file('a2', '01.wav')],
    scripts: [file('s1', '甲01.txt')],
    inserts: [file('i1', '甲01.png')],
    choices: [{ audioId: 'a1', scriptId: null }],
  })
  assert.equal(result.rows[0]!.script.status, 'none')
  assert.equal(result.rows[0]!.script.source, 'explicit')
  assert.equal(result.rows[1]!.script.fileId, 's1')
  assert.equal(result.rows[1]!.script.source, 'auto')
  assert.equal(result.rows[0]!.insert.status, 'matched')
  assert.equal(result.rows[0]!.insert.source, 'auto')
  assert.equal(result.rows[0]!.insert.fileId, 'i1')
  assert.equal(result.rows[1]!.insert.status, 'ambiguous')
  assert.deepEqual(
    result.rows[1]!.insert.candidates.map((entry) => entry.id),
    ['i1'],
  )
  assert.equal(result.counts.insertsPaired, 1)
})
