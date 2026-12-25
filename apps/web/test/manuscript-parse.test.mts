import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseManuscriptFile, pasteManuscript } from '../lib/manuscript-parse.ts'
import { buildZip, docxBytes, documentXml } from './support/manuscript-zip-fixture.mts'

const encoder = new TextEncoder()

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

async function parseOk(bytes: Uint8Array, name: string, expectedByteSize?: number) {
  const result = await parseManuscriptFile(bytes, name, expectedByteSize)
  assert.equal(result.ok, true, result.ok ? '' : `${result.error.code}: ${result.error.message}`)
  if (!result.ok) throw new Error('parse failed')
  return result.source
}

async function parseFail(bytes: Uint8Array, name: string, code: string, expectedByteSize?: number) {
  const result = await parseManuscriptFile(bytes, name, expectedByteSize)
  assert.equal(result.ok, false)
  if (result.ok) throw new Error('预期解析失败')
  assert.equal(result.error.code, code)
  return result.error
}

test('DOCX 在浏览器解析正文段落，支持存储与 deflate、多个 run 与表格顺序', async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>今天去</w:t></w:r><w:r><w:t>公园，</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>表格里的段落</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:t xml:space="preserve"> 看到一只猫。 </w:t></w:r></w:p>
</w:body></w:document>`
  for (const deflate of [false, true]) {
    const bytes = await docxBytes(xml, { deflate })
    const source = await parseOk(bytes, '合成文案.docx')
    assert.equal(source.format, 'docx')
    assert.equal(source.parsedBy, 'browser')
    assert.equal(source.text, '今天去公园，\n表格里的段落\n 看到一只猫。')
    assert.deepEqual(source.paragraphs, ['今天去公园，', '表格里的段落', '看到一只猫。'])
  }
})

test('DOCX 损坏、缺正文、超限、不安全标记与格式错误明确提示', async () => {
  const badZip = await parseFail(encoder.encode('not a zip'), '坏.docx', 'docx-unreadable')
  assert.equal(badZip.message, '无法读取这个 Word 文档，请另存为 DOCX 或粘贴文案。')
  const missing = await parseFail(
    await buildZip([{ name: 'docProps/core.xml', data: encoder.encode('<x/>') }]),
    '缺正文.docx',
    'docx-unreadable',
  )
  assert.equal(missing.message, '无法读取这个 Word 文档，请另存为 DOCX 或粘贴文案。')
  const unsafe = await parseFail(await docxBytes('<!DOCTYPE foo><w:document/>'), '不安全.docx', 'docx-unsafe')
  assert.equal(unsafe.message, '请使用标准 Word 文档。')
  const entity = await parseFail(
    await docxBytes('<w:document><!ENTITY x "y"></w:document>'),
    '实体.docx',
    'docx-unsafe',
  )
  assert.equal(entity.message, '请使用标准 Word 文档。')
  const tooLarge = await parseFail(
    await buildZip([
      {
        name: 'word/document.xml',
        data: encoder.encode('<w:document/>'),
        uncompressedSizeOverride: 16_000_001,
      },
    ]),
    '过大.docx',
    'docx-too-large',
  )
  assert.equal(tooLarge.message, '文档过大，请只粘贴本条视频的文案。')
  const malformed = await parseFail(
    await docxBytes('<w:document><w:body><w:p><w:t>未闭合</w:p></w:body></w:document>'),
    '坏XML.docx',
    'docx-unreadable',
  )
  assert.equal(malformed.message, '无法读取这个 Word 文档，请另存为 DOCX 或粘贴文案。')
  const badEntity = await parseFail(
    await docxBytes('<w:document><w:t>&bogus;</w:t></w:document>'),
    '坏实体.docx',
    'docx-unreadable',
  )
  assert.equal(badEntity.message, '无法读取这个 Word 文档，请另存为 DOCX 或粘贴文案。')
  const badCrc = await parseFail(
    await buildZip([
      {
        name: 'word/document.xml',
        data: encoder.encode(documentXml(['内容'])),
        crcOverride: 1,
      },
    ]),
    '校验坏.docx',
    'docx-unreadable',
  )
  assert.equal(badCrc.message, '无法读取这个 Word 文档，请另存为 DOCX 或粘贴文案。')
})

test('TXT 与 MD 支持 UTF-8、UTF-16 与 GB18030 解码并拒绝无法解码内容', async () => {
  const utf8 = encoder.encode('  今天去公园，\n\n看到一只猫。  ')
  const fromUtf8 = await parseOk(utf8, '文案.txt')
  assert.equal(fromUtf8.text, '今天去公园，\n\n看到一只猫。')
  assert.deepEqual(fromUtf8.paragraphs, ['今天去公园，', '看到一只猫。'])
  const withBom = concat([new Uint8Array([0xef, 0xbb, 0xbf]), utf8])
  assert.equal((await parseOk(withBom, 'BOM.txt')).text, '今天去公园，\n\n看到一只猫。')
  const le = concat([new Uint8Array([0xff, 0xfe]), new Uint8Array(Buffer.from('中文文案', 'utf16le'))])
  assert.equal((await parseOk(le, 'LE.md')).text, '中文文案')
  const beBody = new Uint8Array(Buffer.from('中文文案', 'utf16le'))
  const swapped = new Uint8Array(beBody.length)
  for (let index = 0; index < beBody.length; index += 2) {
    swapped[index] = beBody[index + 1] ?? 0
    swapped[index + 1] = beBody[index] ?? 0
  }
  const be = concat([new Uint8Array([0xfe, 0xff]), swapped])
  const fromBe = await parseOk(be, 'BE.txt')
  assert.equal(fromBe.text, '中文文案')
  assert.equal(fromBe.parsedBy, 'browser')
  const gb = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4, 0xb9, 0xab, 0xd4, 0xb0])
  assert.equal((await parseOk(gb, 'GBK.txt')).text, '中文公园')
  const bad = await parseFail(new Uint8Array([0xff]), '坏编码.txt', 'decode-failed')
  assert.equal(bad.message, '无法读取文案，请另存为 UTF-8。')
  const bad16 = await parseFail(new Uint8Array([0xff, 0xfe, 0x00]), '坏16.txt', 'decode-failed')
  assert.equal(bad16.message, '无法读取文案，请另存为 UTF-8。')
})

test('导入校验文件大小、短读、扩展名、空文本与字数上限', async () => {
  const empty = await parseFail(new Uint8Array(0), '空.txt', 'file-size')
  assert.equal(empty.message, '文案文件为空或超过 12 MB。')
  const big = await parseFail(new Uint8Array(4), '大.txt', 'file-size', 12_000_001)
  assert.equal(big.message, '文案文件为空或超过 12 MB。')
  const short = await parseFail(new Uint8Array([0x61]), '短.txt', 'short-read', 2)
  assert.equal(short.message, '文案没有上传完整，请重试。')
  const unsupported = await parseFail(encoder.encode('文字'), '文档.pdf', 'unsupported-format')
  assert.equal(unsupported.message, '文案支持 TXT、MD 或 DOCX。')
  const blank = await parseFail(encoder.encode('  \n\t '), '空白.txt', 'text-invalid')
  assert.equal(blank.message, '请提供有文字的文案，每条最多 4 万字。')
  const nul = await parseFail(encoder.encode('文\u0000字'), '空字.txt', 'text-invalid')
  assert.equal(nul.message, '请提供有文字的文案，每条最多 4 万字。')
  const tooLong = await parseFail(encoder.encode('字'.repeat(40_001)), '超长.txt', 'text-invalid')
  assert.equal(tooLong.message, '请提供有文字的文案，每条最多 4 万字。')
  const max = await parseOk(encoder.encode('字'.repeat(40_000)), '上限.md')
  assert.equal(max.charCount, 40_000)
})

test('粘贴回退遵循同样文本校验并可形成来源草稿', () => {
  const pasted = pasteManuscript('  第一段\n\n第二段，文字  ')
  assert.equal(pasted.ok, true)
  if (!pasted.ok) return
  assert.equal(pasted.source.format, 'paste')
  assert.equal(pasted.source.parsedBy, 'paste')
  assert.equal(pasted.source.fileName, '粘贴文案')
  assert.equal(pasted.source.text, '第一段\n\n第二段，文字')
  assert.deepEqual(pasted.source.paragraphs, ['第一段', '第二段，文字'])
  assert.ok(pasted.source.byteSize > 0)
  const blank = pasteManuscript('   ')
  assert.equal(blank.ok, false)
  if (!blank.ok) assert.equal(blank.error.message, '请提供有文字的文案，每条最多 4 万字。')
  const tooLong = pasteManuscript('字'.repeat(40_001))
  assert.equal(tooLong.ok, false)
})
