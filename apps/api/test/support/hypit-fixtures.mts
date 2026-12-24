import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { MediaDeps } from '../../src/hypit/media-core.ts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))

export const fixturesDir = resolve(root, 'apps/web/public/ic-013/fixtures')
export const projectFixtureDir = resolve(fixturesDir, 'project')

export function fixturePath(name: string): string {
  return resolve(fixturesDir, name)
}

export function projectFixture(name: string): string {
  return resolve(projectFixtureDir, name)
}

export async function tempDir(
  t: { after(fn: () => Promise<void> | void): void },
  prefix = 'hypit-test-',
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  return dir
}

export function copyProject(destination: string, mutate?: (dir: string) => void): string {
  cpSync(projectFixtureDir, destination, { recursive: true })
  mutate?.(destination)
  return destination
}

export function ffmpegPathForTests(): string {
  return process.env.HYPIT_FFMPEG ?? 'ffmpeg'
}

export function ffprobePathForTests(): string {
  return process.env.HYPIT_FFPROBE ?? 'ffprobe'
}

export function mediaDepsForTests(overrides: Partial<MediaDeps> = {}): MediaDeps {
  return {
    ffmpegPath: ffmpegPathForTests(),
    ffprobePath: ffprobePathForTests(),
    timeoutMs: 30_000,
    ...overrides,
  }
}

function chromiumUnder(rootDir: string): string | undefined {
  if (!existsSync(rootDir)) return undefined
  const entries = readdirSync(rootDir)
    .filter((name) => name.startsWith('chromium_headless_shell-'))
    .sort()
    .reverse()
  for (const entry of entries) {
    const base = join(rootDir, entry)
    for (const sub of readdirSync(base)) {
      const candidate = join(base, sub, 'chrome-headless-shell')
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

export function chromiumPathForTests(): string {
  const configured = process.env.HYPIT_CHROMIUM_PATH
  if (configured !== undefined && configured.length > 0) return configured
  const roots = [join(homedir(), 'Library/Caches/ms-playwright'), '/opt/playwright']
  for (const candidateRoot of roots) {
    const found = chromiumUnder(candidateRoot)
    if (found !== undefined) return found
  }
  throw new Error('找不到测试用 Chromium，可通过 HYPIT_CHROMIUM_PATH 指定')
}

export function parseRational(value: string | undefined): number {
  if (value === undefined) return Number.NaN
  const [num, den] = value.split('/')
  const result = Number(num) / Number(den ?? '1')
  return result
}

type ProbeStream = {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  duration?: string
  nb_frames?: string
  sample_rate?: string
  channels?: number
}

export function ffprobeStreams(filePath: string): ProbeStream[] {
  const raw = execFileSync(
    ffprobePathForTests(),
    ['-v', 'error', '-print_format', 'json', '-show_streams', filePath],
    { encoding: 'utf8' },
  )
  const parsed = JSON.parse(raw) as { streams?: ProbeStream[] }
  return parsed.streams ?? []
}

export function grayStats(
  filePath: string,
  seekSeconds: number,
  crop: string,
): { count: number; stddev: number; bright: number } {
  const result = spawnSync(
    ffmpegPathForTests(),
    [
      '-v',
      'error',
      '-ss',
      String(seekSeconds),
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-vf',
      `crop=${crop},format=gray`,
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  )
  if (result.status !== 0) throw new Error(result.stderr.toString('utf8'))
  const raw = result.stdout
  let sum = 0
  let sumSquares = 0
  let bright = 0
  for (const value of raw) {
    sum += value
    sumSquares += value * value
    if (value > 150) bright += 1
  }
  const count = raw.length
  const mean = count === 0 ? 0 : sum / count
  const variance = count === 0 ? 0 : Math.max(0, sumSquares / count - mean * mean)
  return { count, stddev: Math.sqrt(variance), bright }
}

export function readText(filePath: string): string {
  return readFileSync(filePath, 'utf8')
}
