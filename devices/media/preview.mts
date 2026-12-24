import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  statfs,
  unlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(homedir(), '.optisensus', 'preview-v1')
const proxy = 'preview.mp4'
const page = 'index.html'
const marker = 'optisensus.json'
const recipe = 'h264-aac-1280x720-v1'
const limit = 4 * 1024 ** 3
const expiry = 30 * 86400_000
const formats = 'mov,matroska,webm,avi,mpegts'
const inputArgs = ['-protocol_whitelist', 'file', '-format_whitelist', formats]

async function digest(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function regular(file: string) {
  const s = await lstat(file)
  if (!s.isFile()) throw new Error('需要普通文件')
  return s
}

function complete(files: string[]) {
  return files.length === 3 && [marker, page, proxy].every((f) => files.includes(f))
}

// Only recognize complete entries produced by this utility. Never recurse into user content.
async function entry(base: string, id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) return
  const dir = join(base, id)
  if (!(await lstat(dir)).isDirectory()) return
  const files = await readdir(dir)
  if (!complete(files)) return
  const meta = await regular(join(dir, marker))
  if (meta.size > 1024) return
  const info = JSON.parse(await readFile(join(dir, marker), 'utf8'))
  if (info.recipe !== recipe || info.id !== id) return
  const video = await regular(join(dir, proxy))
  const html = await regular(join(dir, page))
  if (video.size !== info.bytes || !video.size || html.size !== info.htmlSize) return
  return {
    dir,
    id,
    size: meta.size + video.size + html.size,
    last: meta.mtimeMs,
    hash: String(info.hash),
    htmlHash: String(info.htmlHash),
  }
}

async function intact(item: NonNullable<Awaited<ReturnType<typeof entry>>>) {
  return (
    (await digest(join(item.dir, page))) === item.htmlHash &&
    (await digest(join(item.dir, proxy))) === item.hash
  )
}

async function entries(base: string) {
  const items = []
  for (const id of await readdir(base)) {
    const item = await entry(base, id).catch(() => undefined)
    if (item) items.push(item)
  }
  return items
}

export async function prune(base: string, keep: string, budget = limit, now = Date.now()) {
  const items = await entries(base)
  let used = items.reduce((sum, item) => sum + item.size, 0)
  let removed = 0
  for (const item of items.sort((a, b) => a.last - b.last)) {
    if (item.id === keep || (now - item.last < expiry && used <= budget)) continue
    if (!(await intact(item))) continue
    for (const f of [proxy, page, marker]) await unlink(join(item.dir, f))
    await rmdir(item.dir)
    used -= item.size
    removed++
  }
  return { removed, used }
}

function encode(input: string, out: string, available: number) {
  execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-n',
      ...inputArgs,
      '-threads',
      '2',
      '-i',
      input,
      '-map',
      '0:V:0',
      '-map',
      '0:a:0?',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-vf',
      "scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1",
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-preset',
      'veryfast',
      '-crf',
      '24',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      '-fs',
      String(available),
      out,
    ],
    { timeout: 3600000, killSignal: 'SIGKILL', stdio: ['ignore', 'ignore', 'pipe'] },
  )
}

async function buildProxy(
  input: string,
  base: string,
  id: string,
  original: Awaited<ReturnType<typeof regular>>,
) {
  const dir = join(base, id)
  const disk = await statfs(base)
  const available = Math.min(limit, disk.bavail * disk.bsize - 512 * 1024 ** 2)
  if (available < 1024 ** 2) throw new Error('可用空间不足，需为系统保留 512 MiB')
  const tmp = await mkdtemp(join(base, '.building-'))
  try {
    const out = join(tmp, proxy)
    encode(input, out, available)
    const bytes = (await regular(out)).size
    if (!bytes || bytes >= available) throw new Error('代理为空或达到空间上限')
    const html = await readFile(new URL('./player.html', import.meta.url))
    await writeFile(join(tmp, page), html)
    await writeFile(
      join(tmp, marker),
      JSON.stringify({
        id,
        recipe,
        bytes,
        hash: await digest(out),
        htmlSize: html.length,
        htmlHash: createHash('sha256').update(html).digest('hex'),
      }),
    )
    const after = await stat(input)
    if (after.size !== original.size || after.mtimeMs !== original.mtimeMs || after.ino !== original.ino)
      throw new Error('处理期间原片发生变化，请重新选择')
    await rename(tmp, dir)
  } finally {
    await rm(tmp, { force: true, recursive: true })
  }
}

export async function preview(source: string, base = root) {
  const input = await realpath(source)
  const original = await regular(input)
  await mkdir(base, { recursive: true, mode: 0o700 })
  if (!(await lstat(base)).isDirectory()) throw new Error('缓存根目录不能是链接')
  const actualBase = await realpath(base)
  if (input.startsWith(actualBase + sep)) throw new Error('请选择缓存目录之外的原片')
  const id = await digest(input)
  const dir = join(base, id)
  const url = pathToFileURL(join(dir, page)).href
  const hit = await entry(base, id).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
    return undefined
  })
  if (hit && !(await intact(hit))) throw new Error('缓存文件已变化，请检查并移走该缓存目录：' + dir)
  if (!hit) {
    await buildProxy(input, base, id, original)
  }
  const now = new Date()
  await utimes(join(dir, marker), now, now)
  const cleanup = await prune(base, id)
  return { id, url, cached: !!hit, ...cleanup }
}

if (import.meta.main) {
  try {
    const file = process.argv[2]
    if (!file || process.argv.length !== 3) throw new Error('用法：pnpm preview "本地视频路径"')
    const result = await preview(file)
    console.log(result.cached ? '已复用代理' : '代理已生成', '· 清理', result.removed, '项')
    console.log(result.url)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
