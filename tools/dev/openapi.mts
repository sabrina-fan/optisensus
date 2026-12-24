import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { run } from '../migration/contracts.mts'

const version = '1.46.0'
const hashes = new Map([
  ['darwin_all', 'a3e21a4d715f4b53ab2cef7cc5c8ec3da5916eefb60c318bf34a829ec0ab05ec'],
  ['linux_amd64', 'f426537c8798109d096d2b72e63b02bfcc1de03f3b732c215032b872f76b39c9'],
  ['linux_arm64', '10b4eaab5e1f43021a9963b9087710b0603c430cb14b24c5897568cffce275a9'],
  ['windows_amd64', '972b2ebd524e16100839f1e476f4844df4fa2e3ed88ccbabc3e5406eb48a5474'],
  ['windows_arm64', '0822efec1fb459aef147a976988e7b8c51d680c74af722416115b5ad229af6cd'],
])
const cache = resolve('.cache', 'oasdiff')
const filename = process.platform === 'win32' ? 'oasdiff.exe' : 'oasdiff'

// 只有从校验过的发行包独立核对过二进制摘要的平台才复用解包结果。
const macDigest = '36b65ca8418a985b1515179e8ee7d4b18b81fb2e88eb627cfe94683c9aac4f9d'
function verified(binary: string) {
  return (
    existsSync(binary) &&
    lstatSync(binary).isFile() &&
    createHash('sha256').update(readFileSync(binary)).digest('hex') === macDigest
  )
}

function install(dir: string) {
  const os = process.platform === 'win32' ? 'windows' : process.platform
  const target = os === 'darwin' ? 'darwin_all' : os + '_' + (process.arch === 'x64' ? 'amd64' : process.arch)
  const expected = hashes.get(target)
  assert(expected, 'oasdiff 不支持该平台 ' + target)
  const cached = resolve(cache, 'oasdiff-' + version + '-' + target)
  if (target === 'darwin_all' && verified(cached)) return cached
  const asset = 'oasdiff_' + version + '_' + target + '.tar.gz'
  const local = resolve(cache, asset)
  const archive = existsSync(local) ? local : resolve(dir, asset)
  if (archive !== local) {
    const url = 'https://github.com/oasdiff/oasdiff/releases/download/v' + version + '/' + asset
    execFileSync(
      'curl',
      [
        '--proto',
        '=https',
        '--proto-redir',
        '=https',
        '--fail',
        '-LsS',
        '--max-time',
        '150',
        url,
        '-o',
        archive,
      ],
      { timeout: 155000 },
    )
  }
  assert.equal(
    createHash('sha256').update(readFileSync(archive)).digest('hex'),
    expected,
    'oasdiff SHA-256 不符',
  )
  if (archive !== local) renameSync(archive, local)
  const binary = resolve(dir, filename)
  writeFileSync(
    binary,
    execFileSync('tar', ['-xOzf', local, filename], { timeout: 15000, maxBuffer: 80 * 1024 * 1024 }),
    { mode: 0o700 },
  )
  if (target !== 'darwin_all') return binary
  assert(verified(binary), '解包后 oasdiff 摘要不符')
  renameSync(binary, cached)
  return cached
}

function document(text: string) {
  JSON.parse(text, (key, value: unknown) => {
    if (key === '$ref' || key === '$dynamicRef')
      assert(typeof value === 'string' && value.startsWith('#'), '只允许文档内引用')
    return value
  })
  return text
}
function compare(binary: string, dir: string, original: string, current: string) {
  const before = resolve(dir, 'base.json'),
    after = resolve(dir, 'revision.json')
  writeFileSync(before, document(original))
  writeFileSync(after, document(current))
  execFileSync(binary, ['breaking', before, after, '--fail-on', 'ERR'], { timeout: 20000, stdio: 'inherit' })
}

function contracts() {
  const ref =
    process.env.ARCH_BASE ||
    process.env.CI_MERGE_REQUEST_DIFF_BASE_SHA ||
    process.env.CI_COMMIT_BEFORE_SHA ||
    'HEAD'
  assert(/^(HEAD|[0-9a-f]{7,64})$/i.test(ref), '基准须为提交 SHA')
  const base = /^0+$/.test(ref) ? 'HEAD' : ref
  const old = run('git', ['ls-tree', '-rz', '--name-only', base, '--', 'contracts'])
    .split('\0')
    .filter((path) => /^contracts\/[^/]+\/openapi\.json$/.test(path))
  const changed = []
  for (const path of old) {
    assert(existsSync(path), '已删除接口契约 ' + path)
    const before = run('git', ['show', base + ':' + path])
    const after = readFileSync(path, 'utf8')
    if (before !== after) changed.push({ path, before, after })
  }
  return changed
}

mkdirSync(cache, { recursive: true })
const dir = mkdtempSync(resolve(cache, 'run-'))
try {
  const [command, first, second] = process.argv.slice(2)
  if (command === 'install') console.log(run(install(dir), ['--version']).trim())
  else if (command === 'compare' && first && second)
    compare(install(dir), dir, readFileSync(first, 'utf8'), readFileSync(second, 'utf8'))
  else {
    assert(!command, '使用 install 或 compare 旧文件 新文件')
    const changes = contracts()
    if (changes.length) {
      const cli = install(dir)
      for (const { path, before, after } of changes) {
        console.log('核对接口兼容性', path)
        compare(cli, dir, before, after)
      }
    } else console.log('没有既有契约变更，跳过 oasdiff')
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
