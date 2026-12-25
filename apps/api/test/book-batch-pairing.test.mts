import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BATCH_MAX_ITEMS, pairBatchFiles, uniqueNumberOf } from '../src/books/creation.ts'

function file(id: string, name: string, byteSize?: number) {
  return byteSize === undefined ? { id, name } : { id, name, byteSize }
}

test('CY-015 配对领域：前导零唯一编号与多组数字边界', () => {
  assert.equal(BATCH_MAX_ITEMS, 30)
  assert.equal(uniqueNumberOf('甲01.wav'), '1')
  assert.equal(uniqueNumberOf('乙002.wav'), '2')
  assert.equal(uniqueNumberOf('丙000.wav'), '0')
  assert.equal(uniqueNumberOf('丁10.mp3'), '10')
  assert.equal(uniqueNumberOf('第01集02.wav'), null)
  assert.equal(uniqueNumberOf('没有编号.wav'), null)
  assert.equal(uniqueNumberOf('子目录/戊01.txt'), '1')
})

test('CY-015 配对领域：同名优先于唯一编号，文案与截图分别配对', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '甲01.wav')],
    scripts: [file('s1', '甲01.txt'), file('s2', '乙1.txt')],
    inserts: [file('i1', '乙1.png'), file('i2', '甲01.png')],
  })
  assert.equal(result.rows.length, 1)
  const row = result.rows[0]!
  assert.equal(row.script.status, 'matched')
  assert.equal(row.script.source, 'auto')
  assert.equal(row.script.fileId, 's1')
  assert.equal(row.insert.status, 'matched')
  assert.equal(row.insert.fileId, 'i2')
  assert.deepEqual(
    result.unused.scripts.map((entry) => entry.id),
    ['s2'],
  )
  assert.deepEqual(
    result.unused.inserts.map((entry) => entry.id),
    ['i1'],
  )
  assert.equal(result.counts.scriptsPaired, 1)
  assert.equal(result.counts.insertsPaired, 1)
})

test('CY-015 配对领域：去前导零后的唯一编号匹配与 30 条上限之外的忽略', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '乙002.wav'), file('a2', '丁10.wav')],
    scripts: [file('s1', '乙2.txt'), file('s2', '丁010.md')],
    inserts: [file('i1', '丁10.webp')],
  })
  assert.equal(result.rows[0]!.script.fileId, 's1')
  assert.equal(result.rows[1]!.script.fileId, 's2')
  assert.equal(result.rows[1]!.insert.fileId, 'i1')
})

test('CY-015 配对领域：多文件歧义与重复编号行歧义交给用户，不猜测', () => {
  const multiple = pairBatchFiles({
    audios: [file('a1', '丙01.wav')],
    scripts: [file('s1', '丙1.txt'), file('s2', '丁001.txt')],
    inserts: [file('i1', '丙01.png'), file('i2', '丙01.jpg')],
  })
  const row = multiple.rows[0]!
  assert.equal(row.script.status, 'ambiguous')
  assert.equal(row.script.fileId, null)
  assert.deepEqual(
    row.script.candidates.map((entry) => entry.id),
    ['s1', 's2'],
  )
  assert.equal(row.insert.status, 'ambiguous')
  assert.deepEqual(
    row.insert.candidates.map((entry) => entry.id),
    ['i1', 'i2'],
  )
  assert.ok(multiple.unused.scripts.some((entry) => entry.id === 's1'))
  assert.equal(multiple.counts.scriptsPaired, 0)

  const duplicateRows = pairBatchFiles({
    audios: [file('a1', '戊01.wav'), file('a2', '戊001.wav')],
    scripts: [file('s1', '己1.txt')],
  })
  assert.equal(duplicateRows.rows[0]!.script.status, 'ambiguous')
  assert.equal(duplicateRows.rows[1]!.script.status, 'ambiguous')
  assert.equal(duplicateRows.counts.scriptsPaired, 0)

  const stemWins = pairBatchFiles({
    audios: [file('a1', '庚02.wav')],
    scripts: [file('s1', '庚02.txt'), file('s2', '辛2.txt')],
  })
  assert.equal(stemWins.rows[0]!.script.status, 'matched')
  assert.equal(stemWins.rows[0]!.script.fileId, 's1')
})

test('CY-015 配对领域：显式选择与不使用覆盖自动配对', () => {
  const result = pairBatchFiles({
    audios: [file('a1', '丙01.wav'), file('a2', '甲01.wav')],
    scripts: [file('s1', '丙1.txt'), file('s2', '丁001.txt'), file('s3', '甲01.txt')],
    inserts: [file('i1', '甲01.png')],
    choices: [
      { audioId: 'a1', scriptId: 's2', insertId: null },
      { audioId: 'a2', scriptId: null, insertId: 'i1' },
    ],
  })
  const first = result.rows[0]!
  assert.equal(first.script.status, 'matched')
  assert.equal(first.script.source, 'explicit')
  assert.equal(first.script.fileId, 's2')
  assert.equal(first.insert.status, 'none')
  assert.equal(first.insert.source, 'explicit')
  const second = result.rows[1]!
  assert.equal(second.script.status, 'none')
  assert.equal(second.script.source, 'explicit')
  assert.equal(second.insert.source, 'explicit')
  assert.equal(second.insert.fileId, 'i1')
  assert.deepEqual(
    result.unused.scripts.map((entry) => entry.id),
    ['s1', 's3'],
  )
  assert.deepEqual(result.unused.inserts, [])
})

test('CY-015 配对领域：拒绝重复添加并核对 30 条上限', () => {
  const duplicate = pairBatchFiles({
    audios: [file('a1', '甲01.wav'), file('a1', '甲01.wav'), file('a2', '乙02.wav')],
  })
  assert.equal(duplicate.rows.length, 2)
  assert.deepEqual(
    duplicate.rejected.map((entry) => [entry.id, entry.reason]),
    [['a1', 'duplicate']],
  )
  assert.equal(duplicate.counts.accepted, 2)
  assert.equal(duplicate.counts.rejected, 1)
  assert.equal(duplicate.counts.maxItems, 30)

  const many = Array.from({ length: 31 }, (_, index) =>
    file(`a${index + 1}`, `配音${String(index + 1).padStart(2, '0')}.wav`),
  )
  const full = pairBatchFiles({ audios: many })
  assert.equal(full.rows.length, 30)
  assert.equal(full.rejected.length, 1)
  assert.equal(full.rejected[0]!.id, 'a31')
  assert.equal(full.rejected[0]!.reason, 'limit')
  assert.equal(full.counts.accepted, 30)
  assert.equal(full.counts.rejected, 1)

  const overWithDuplicate = pairBatchFiles({
    audios: [
      ...Array.from({ length: 30 }, (_, index) => file(`b${index + 1}`, `批量${index + 1}.wav`)),
      file('b1', '批量1.wav'),
      file('b31', '批量31.wav'),
    ],
  })
  assert.equal(overWithDuplicate.rows.length, 30)
  assert.deepEqual(
    overWithDuplicate.rejected.map((entry) => [entry.id, entry.reason]),
    [
      ['b1', 'duplicate'],
      ['b31', 'limit'],
    ],
  )
})

test('CY-015 配对领域：文件格式、空文件与大小上限拒绝原因', () => {
  const result = pairBatchFiles({
    audios: [
      file('a1', '甲01.wav', 0),
      file('a2', '甲02.exe', 10),
      file('a3', '甲03.wav', 3_000_000_001),
      file('a4', '甲04.wav', 1024),
    ],
    scripts: [file('s1', '甲04.pdf', 10), file('s2', '甲04.txt', 200)],
    inserts: [file('i1', '甲04.png', 20_000_001), file('i2', '甲04.png', 200)],
  })
  assert.deepEqual(
    result.rejected.map((entry) => [entry.kind, entry.id, entry.reason]),
    [
      ['audio', 'a1', 'empty'],
      ['audio', 'a2', 'unsupported-format'],
      ['audio', 'a3', 'too-large'],
      ['script', 's1', 'unsupported-format'],
      ['insert', 'i1', 'too-large'],
    ],
  )
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0]!.audioId, 'a4')
  assert.equal(result.rows[0]!.script.fileId, 's2')
  assert.equal(result.rows[0]!.insert.fileId, 'i2')
  assert.equal(result.counts.rejected, 5)
})
