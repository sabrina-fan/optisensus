import { copyFileSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'

// 旧快照可能没有对应功能。只有入口存在时，配套脚本才是必需的。
const workers = [
  ['depth-video-work.js', 'depth-flow.py'],
  ['jm/reference-media-faces.js', 'jm/reference-face.py'],
] as const

export function hasPythonWorkers(directory: string) {
  return workers.every(([entry, script]) => {
    if (!lstatSync(resolve(directory, entry), { throwIfNoEntry: false })) return true
    const file = lstatSync(resolve(directory, script), { throwIfNoEntry: false })
    return file?.isFile() && file.size > 0
  })
}

if (import.meta.main) {
  const api = resolve(import.meta.dirname, '../../apps/api')
  for (const [, script] of workers) {
    copyFileSync(resolve(api, 'src', script), resolve(api, 'dist', script))
  }
  if (!hasPythonWorkers(resolve(api, 'dist'))) throw new Error('API 构建缺少配套 Python 脚本')
}
