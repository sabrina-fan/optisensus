import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const WORKER_MAIN = fileURLToPath(new URL('../../src/render/worker-main.ts', import.meta.url))
export const FAKE_IMAGE = 'optisensus-render@sha256:worker-test'
export const JOB_A = 'aaaaaaaa1111'
export const JOB_B = 'bbbbbbbb2222'
export const JOB_C = 'cccccccc3333'

const FAKE_DOCKER_SCRIPT = `#!/bin/sh
printf '%s\\n' "$*" >> "$0.argv.log"
if [ "$1" = "--context" ]; then shift 2; fi
sub="$1"; shift
case "$sub" in
  ps)
    cat "$0.ps" 2>/dev/null
    exit 0
    ;;
  inspect)
    id="$1"
    if [ -f "$0.inspect.$id" ]; then cat "$0.inspect.$id"; exit 0; fi
    exit 1
    ;;
  container)
    exit 1
    ;;
  rm)
    printf '%s\\n' "$*" >> "$0.rm.log"
    exit 0
    ;;
  run)
    printf '%s\\n' "$*" >> "$0.run.log"
    env > "$0.run.env"
    mode="$(cat "$0.mode" 2>/dev/null || printf echo)"
    case "$mode" in
      echo)
        printf 'worker-fake-output'
        ;;
      sleep)
        printf '%s\\n' "$$" >> "$0.child.pids"
        exec sleep 30
        ;;
      stream)
        IFS= read -r line || true
        printf 'stream:%s\\n' "$line"
        ;;
      big)
        dd if=/dev/zero bs=1024 count=8 2>/dev/null | tr '\\0' 'x'
        ;;
      fail3)
        printf 'boom' >&2
        exit 3
        ;;
      fail127)
        printf 'missing' >&2
        exit 127
        ;;
      write-output)
        prev=""
        out=""
        for arg in "$@"; do
          if [ "$prev" = "-v" ]; then
            case "$arg" in
              *:/work/output:rw) out="\${arg%:/work/output:rw}" ;;
            esac
          fi
          prev="$arg"
        done
        if [ -n "$out" ]; then printf 'fake-rendered-bytes' > "$out/result.bin"; fi
        printf 'encoded'
        ;;
      *)
        printf 'unknown-mode\\n' >&2
        exit 64
        ;;
    esac
    exit 0
    ;;
  *)
    printf 'unexpected-subcommand\\n' >&2
    exit 64
    ;;
esac
`

export function writeFakeDocker(dir: string): string {
  const script = join(dir, 'fake-docker.sh')
  writeFileSync(script, FAKE_DOCKER_SCRIPT)
  chmodSync(script, 0o755)
  return script
}

export function setFakeMode(script: string, mode: string): void {
  writeFileSync(`${script}.mode`, `${mode}\n`)
}

export function readLinesIfExists(path: string): string[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
}

export function killRecordedChildren(script: string): void {
  for (const raw of readLinesIfExists(`${script}.child.pids`)) {
    const pid = Number(raw)
    if (!Number.isInteger(pid) || pid <= 0) continue
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      /* 已退出 */
    }
  }
}

export async function withTempWorkRoot(fn: (workRoot: string) => Promise<void>): Promise<void> {
  const base = process.env.OPTISENSUS_RENDER_SANDBOX_TEST_SHARED_ROOT ?? '/tmp'
  await mkdir(base, { recursive: true, mode: 0o700 })
  const workRoot = await mkdtemp(join(base, 'optisensus-worker-'))
  try {
    await fn(workRoot)
  } finally {
    await rm(workRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
  }
}

export function inspectFixture(
  id: string,
  containerName: string,
  jobId: string,
  createdMs: number,
  options: { ownerScope: string; status?: string },
): string {
  const status = options.status ?? 'running'
  return JSON.stringify([
    {
      Id: id,
      Name: `/${containerName}`,
      Created: new Date(createdMs).toISOString(),
      State: { Status: status },
      Config: {
        Labels: {
          'optisensus.render.sandbox': '1',
          'optisensus.render.job': jobId,
          'optisensus.render.owner': options.ownerScope,
        },
      },
    },
  ])
}
