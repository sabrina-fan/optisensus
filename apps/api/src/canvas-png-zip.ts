import { assertKeys, failInput, plainRecord } from './canvas/validate.ts'
import { createImportContext } from './imports/context.ts'
import { readZipArchive } from './imports/zip.ts'

function bad(): never {
  return failInput('画布切图包无效')
}

// 在通用 ZIP 读取器之前拒绝压缩、加密、数据描述符、隐藏成员和偏移重叠。
function trailer(body: Buffer) {
  const end = body.length - 22
  if (
    end < 0 ||
    body.readUInt32LE(end) !== 0x06054b50 ||
    body.readUInt16LE(end + 20) !== 0 ||
    body.readUInt32LE(end + 4) !== 0
  )
    return bad()
  const count = body.readUInt16LE(end + 10)
  if (count < 2 || count > 65 || body.readUInt16LE(end + 8) !== count) return bad()
  const start = body.readUInt32LE(end + 16)
  if (start + body.readUInt32LE(end + 12) !== end) return bad()
  return { start, end, count }
}

function storedSize(row: Buffer, offset: number) {
  const flags = row.readUInt16LE(8)
  const size = row.readUInt32LE(20)
  if (
    (flags !== 0 && flags !== 2048) ||
    row.readUInt16LE(10) !== 0 ||
    row.readUInt32LE(42) !== offset ||
    size !== row.readUInt32LE(24)
  )
    return bad()
  if (!size) return bad()
  return size
}

function checkName(row: Buffer, name: string) {
  if (
    row.readUInt16LE(28) !== name.length ||
    row.readUInt32LE(30) !== 0 ||
    row.readUInt16LE(34) !== 0 ||
    row.toString('latin1', 46, 46 + name.length) !== name
  )
    return bad()
}

function checkLocal(local: Buffer, row: Buffer, name: string) {
  const flags = row.readUInt16LE(8)
  if (
    local.readUInt32LE(0) !== 0x04034b50 ||
    local.readUInt32LE(6) !== flags ||
    local.readUInt32LE(26) !== name.length ||
    local.toString('latin1', 30, 30 + name.length) !== name
  )
    return bad()
  if (!local.subarray(14, 26).equals(row.subarray(16, 28))) return bad()
}

function directory(body: Buffer) {
  const { start, end, count } = trailer(body)
  let offset = 0,
    central = start
  for (let n = 0; n < count; n++) {
    const name = n === 0 ? 'manifest.json' : String(n - 1) + '.png'
    if (central + 46 + name.length > end || offset + 30 + name.length > start) return bad()
    const row = body.subarray(central)
    const local = body.subarray(offset)
    const size = storedSize(row, offset)
    checkName(row, name)
    checkLocal(local, row, name)
    if (n === 0 && size > 65536) return bad()
    central += 46 + name.length
    offset += 30 + name.length + size
  }
  if (central !== end || offset !== start) return bad()
  return count
}

export function pngMembers(body: Buffer) {
  const count = directory(body)
  const ctx = createImportContext(new Map(), false)
  const members = readZipArchive(body, ctx)
  const manifest = members.get('manifest.json')
  if (ctx.findings.length || ctx.damagedMembers.length || !manifest || members.size !== count) return bad()
  let parsed: unknown
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(manifest)
    // 根键加每项四个键和两个字符串值，均不含引号。额外的键不能被 JSON.parse 静默覆盖。
    if (text.match(/"/gu)?.length !== 2 * (1 + 6 * (count - 1))) return bad()
    parsed = JSON.parse(text)
  } catch {
    return bad()
  }
  const data = plainRecord(parsed, 'manifest', failInput)
  assertKeys(data, ['items'], [], 'manifest', failInput)
  if (!Array.isArray(data.items) || data.items.length !== count - 1) return bad()
  return data.items.map((entry: unknown, i) => ({ entry, bytes: members.get(String(i) + '.png') ?? bad() }))
}
