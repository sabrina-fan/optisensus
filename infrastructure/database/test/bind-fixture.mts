import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { sanitizedEnv } from '../support/env.mts'

const id = 'a'.repeat(64)
const network = 'b'.repeat(64)
const endpoint = 'c'.repeat(64)
const reason =
  'failed to set up container networking: driver failed programming external connectivity on endpoint'

export function bindLog(project: string, port: number) {
  const name = project + '-postgres-1'
  const error = `Error response from daemon: ${reason} ${name} (${endpoint}): failed to bind host port 127.0.0.1:${port}/tcp: address already in use`
  return ` Network ${project}_default Creating
 Network ${project}_default Created
 Container ${name} Creating
 Container ${name} Created
 Container ${name} Starting
 Container ${name} ${error}
${error}`
}

type Scenario =
  | 'twice'
  | 'old-volume'
  | 'running'
  | 'wrong-port'
  | 'wrong-id'
  | 'residue'
  | 'cancel'
  | 'down-failed'

function fakeEngine(scenario: Scenario) {
  const log = bindLog('${project}', 60342).replaceAll('60342', '$port')
  const failure = log.split('Error response from daemon: ').at(-1)
  return `#!/bin/sh
set -eu
dir=$(dirname "$0")
if [ "$1" = context ]; then echo unix:///tmp/unused.sock; exit 0; fi
mode=${scenario}
if [ "$3" = compose ]; then
  project=$5
  port=$TEST_POSTGRES_HOST_PORT
  shift 9
  echo "$1 $project $port" >> "$dir/calls"
  case "$1" in
    up)
      echo "$project $port" > "$dir/instance"
      cat >&2 <<END
${log}
END
      exit 1 ;;
    down)
      if [ "$mode" = down-failed ]; then exit 1; fi
      if [ "$mode" != residue ]; then rm "$dir/instance"; fi
      if [ "$mode" = cancel ]; then kill -TERM "$PPID"; fi
      exit 0 ;;
  esac
  exit 64
fi
if [ "$mode" = old-volume ] && [ "$3" = volume ]; then echo retained; exit 0; fi
if [ ! -f "$dir/instance" ]; then exit 0; fi
read -r project port < "$dir/instance"
case "$3" in
  ps) echo ${id} ;;
  network)
    if [ "$4" = inspect ]; then echo "$project"_default; else echo ${network}; fi ;;
  volume) ;;
  inspect)
    state=created
    if [ "$mode" = running ]; then state=running; fi
    actual=${id}
    if [ "$mode" = wrong-id ]; then actual=${network}; fi
    if [ "$mode" = wrong-port ]; then port=5432; fi
    echo "$actual|/$project-postgres-1|$project|postgres|$state|0001-01-01T00:00:00Z|0|127.0.0.1:$port;|${failure}" ;;
  *) exit 65 ;;
esac
`
}

export async function bindAttempts(scenario: Scenario) {
  const dir = mkdtempSync(join(tmpdir(), 'pg-bind-'))
  try {
    writeFileSync(join(dir, 'docker'), fakeEngine(scenario), { mode: 0o700 })
    const calls = join(dir, 'calls')
    writeFileSync(calls, '')
    const entry = new URL('../support/container.mts', import.meta.url).href
    const script = `import { startTestPostgres } from '${entry}'
      try { await startTestPostgres() }
      catch(error) { console.log(error.message) }`
    const result = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], {
      env: sanitizedEnv({ PATH: dir + ':/usr/bin:/bin' }),
      timeout: 10000,
    }).catch((error: NodeJS.ErrnoException) => {
      if (scenario === 'cancel' && Number(error.code) === 143) return { stdout: 'cancelled' }
      throw error
    })
    const log = readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean)
    return { message: result.stdout.trim(), calls: log.map((line) => line.split(' ')) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
