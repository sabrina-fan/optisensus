// 仅同一次 verify 内复用完整检查。没有磁盘标记或跳过检查的环境变量。
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { existsSync, realpathSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { run } from './contracts.mts'
import { checkImports } from './inventory.mts'

let proof: { inputs: string; report: Buffer } | undefined
export function fingerprint() {
  const files = run('git', [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--exclude=/references/',
    '-z',
    '--',
    '.',
    ':!references',
  ]).split('\0')
  const h = createHash('sha256')
  for (const file of files
    .filter((f) => /\.(?:[cm]?[jt]sx?|pyi?|json|yaml|toml|lock|sql|prisma)$/.test(f))
    .sort()) {
    if (!existsSync(file)) continue
    assert.equal(realpathSync(file), resolve(file))
    const content = readFileSync(file, { flag: 'r' })
    h.update(JSON.stringify([file, content.length])).update(content)
  }
  return h.digest('hex')
}
export function certify(inputs: string) {
  assert.equal(inputs, fingerprint(), '检查期间输入已改变，请重跑')
  proof = { inputs, report: readFileSync('.cache/imports.json') }
}
export function verified() {
  if (!proof) return false
  assert.equal(proof.inputs, fingerprint(), '检查期间输入已改变，请重跑')
  return true
}
export async function checkedImports(files: string[], path: string) {
  if (!proof || !verified()) return checkImports(files, path)
  const { modules } = JSON.parse(proof.report.toString()) as {
    modules: Awaited<ReturnType<typeof checkImports>>
  }
  const scanned = new Set(modules.map((m) => m.source))
  assert(files.every((file) => scanned.has(file)))
  writeFileSync(path, proof.report)
  return modules
}
