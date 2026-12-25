import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateClients } from '../src/generate.mts'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const tsc = resolve(dirname(require.resolve('typescript/package.json')), 'bin/tsc')

await generateClients()
rmSync(resolve(packageRoot, 'dist'), { recursive: true, force: true })
const result = spawnSync(process.execPath, [tsc, '-p', resolve(packageRoot, 'tsconfig.build.json')], {
  cwd: packageRoot,
  stdio: 'inherit',
})
if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)
