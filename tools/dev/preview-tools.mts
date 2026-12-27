import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// 按当前工作目录读取，提交钩子检查索引快照，不能向上回退到根包的同名依赖。
export function checkPreviewTools(dir = 'docs/prototypes/redesign') {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    devDependencies: Record<string, string>
  }
  for (const [name, version] of Object.entries(manifest.devDependencies)) {
    const file = join(dir, 'node_modules', name, 'package.json')
    const installed =
      existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version
    assert(
      installed === version,
      `离线原型缺少匹配的 ${name}@${version}，请在仓库根目录运行 pnpm preview:install`,
    )
  }
}
