import { constants, lstatSync, type BigIntStats } from 'node:fs'
import { lstat, open, realpath, type FileHandle } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isIdentifierValue, isSha256Hex, tryDecodeUtf8 } from '../imports/util.ts'
import { digestJson, isRecord } from './util.ts'

export type IcSourceBinding = {
  readonly sourceDigest: string
  readonly ownerDigest: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly userId: string
}

export function icOwnerDigest(sourceDigest: string, sourceOwnerId: string) {
  return digestJson(['ic-owner-v1', sourceDigest, sourceOwnerId])
}

export function icSourceDigest(bindings: readonly IcSourceBinding[]) {
  return digestJson(normalizedIcSourceBindings(bindings))
}

const maxBytes = 1024 * 1024
const fields = ['sourceDigest', 'ownerDigest', 'workspaceId', 'ownerNamespace', 'userId'] as const

function invalid(): never {
  throw new Error('IC_OWNER_MAP_INVALID')
}
function binding(value: unknown): IcSourceBinding {
  if (!isRecord(value) || Reflect.ownKeys(value).length !== fields.length) invalid()
  function field(key: (typeof fields)[number], valid: (text: string) => boolean): string {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    const text: unknown = descriptor?.value
    if (!descriptor?.enumerable || typeof text !== 'string' || !valid(text)) invalid()
    return text
  }
  return {
    sourceDigest: field('sourceDigest', isSha256Hex),
    ownerDigest: field('ownerDigest', isSha256Hex),
    workspaceId: field('workspaceId', isIdentifierValue),
    ownerNamespace: field('ownerNamespace', isIdentifierValue),
    userId: field('userId', isIdentifierValue),
  }
}

export function normalizedIcSourceBindings(bindings: readonly IcSourceBinding[]): readonly IcSourceBinding[] {
  if (!Array.isArray(bindings)) invalid()
  const owners = new Map<string, IcSourceBinding>()
  const targets = new Set<string>()
  for (const raw of bindings) {
    const row = binding(raw)
    const key = row.sourceDigest + row.ownerDigest
    const target = JSON.stringify([row.sourceDigest, row.workspaceId, row.ownerNamespace, row.userId])
    if (owners.has(key) || targets.has(target)) throw new Error('IC_OWNER_MAP_AMBIGUOUS')
    owners.set(key, row)
    targets.add(target)
  }
  // 固定长度的小写摘要按码位排序，不依赖运行环境的语言设置。
  return [...owners.keys()].sort().map((key) => owners.get(key)!)
}

function parse(bytes: Buffer) {
  const text = tryDecodeUtf8(bytes)
  if (!text) invalid()
  let rows: unknown
  try {
    rows = JSON.parse(text) as unknown
  } catch {
    invalid()
  }
  if (!Array.isArray(rows) || !rows.length) invalid()
  const result = normalizedIcSourceBindings(rows)
  // JSON.parse 会覆盖重复键。通过校验后每个键和值都是不含引号的字符串，
  // 每对恰有四个双引号。被覆盖的成员即使键名采用 Unicode 转义，也会多出引号。
  let quotes = 0
  for (const char of text) if (char === '"') quotes++
  if (quotes !== result.length * fields.length * 4) invalid()
  return result
}

function identity(stat: BigIntStats) {
  if (!stat.isFile() || stat.nlink !== 1n || stat.size < 1n || stat.size > maxBytes) invalid()
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
}

async function verifyPath(path: string, expected: string) {
  if ((await realpath(path)) !== path || identity(await lstat(path, { bigint: true })) !== expected) invalid()
}

async function boundedRead(file: FileHandle, size: number) {
  const bytes = Buffer.alloc(size)
  let offset = 0
  while (offset < size) {
    const { bytesRead } = await file.read(bytes, offset, size - offset, offset)
    if (!bytesRead) invalid()
    offset += bytesRead
  }
  return bytes
}

async function snapshot(input: string) {
  // macOS 的临时目录位于系统别名 /var、/tmp 下，仅展开这两个固定前缀。
  const absolute = resolve(input)
  const path =
    process.platform === 'darwin' && /^\/(?:var|tmp)\//u.test(absolute) ? '/private' + absolute : absolute
  // 首次让出控制权前固定身份，等长替换也不能改变本次读取对象。
  const before = lstatSync(input, { bigint: true })
  const expected = identity(before)
  await verifyPath(path, expected)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (identity(await file.stat({ bigint: true })) !== expected) invalid()
    const bytes = await boundedRead(file, Number(before.size))
    if (identity(await file.stat({ bigint: true })) !== expected) invalid()
    return { path, expected, bytes }
  } finally {
    await file.close()
  }
}
export async function readIcSourceBindings(path: string): Promise<readonly IcSourceBinding[]> {
  const { path: canonical, expected, bytes } = await snapshot(path).catch(invalid)
  const bindings = parse(bytes)
  await verifyPath(canonical, expected).catch(invalid)
  return bindings
}
