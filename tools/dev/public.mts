import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { run } from '../migration/contracts.mts'
import { verifyApi, checkSize } from './budgets.mts'

run('tsc', ['-b', 'tsconfig.modules.json'])
for (const name of ['cycles', 'policy']) {
  verifyApi(
    readFileSync('tools/dev/api/' + name + '.txt', 'utf8'),
    readFileSync('.cache/public/' + name + '/' + name + '.d.mts', 'utf8'),
  )
}
const budgets: { name: string; files: string[]; gzip: number }[] = JSON.parse(
  readFileSync('tools/dev/assets.json', 'utf8'),
)
assert(budgets.length)
for (const { name, files, gzip } of budgets) {
  const assets = files.map((file) => {
    assert.match(file, /^(devices|apps|packages)\/[\w/-]+\.(html|js|mjs|css)$/)
    assert.equal(resolve(file), realpathSync(file))
    return readFileSync(file)
  })
  console.log(name, 'gzip', checkSize(assets, gzip), '/', gzip, 'B')
}
