import { execFile } from 'node:child_process'
import { isIpv4 } from './env-file.mts'
import { errorCodeOf, redactText, shortError } from './redact.mts'
import type { SshObservation } from './types.mts'

export const REMOTE_READONLY_SCRIPT = [
  'printf "HOSTNAME %s\\n" "$(hostname 2>/dev/null)"',
  'printf "TAILSCALE_IP %s\\n" "$(tailscale ip -4 2>/dev/null | head -n 1)"',
  'printf "OS %s\\n" "$(. /etc/os-release 2>/dev/null; printf \'%s\' "$PRETTY_NAME")"',
  'printf "KERNEL %s\\n" "$(uname -r 2>/dev/null)"',
  'printf "CPU %s\\n" "$(nproc 2>/dev/null)"',
  'printf "MEM %s\\n" "$(free -m 2>/dev/null | awk \'/^Mem:/ {print $2" "$7}\')"',
  'printf "SWAP %s\\n" "$(free -m 2>/dev/null | awk \'/^Swap:/ {print $3}\')"',
  'printf "DISK %s\\n" "$(df -Pk / 2>/dev/null | awk \'NR==2 {print $2" "$3" "$4}\')"',
  'printf "LOAD %s\\n" "$(awk \'{print $1" "$2" "$3}\' /proc/loadavg 2>/dev/null)"',
  'printf "UPTIME %s\\n" "$(cut -d. -f1 /proc/uptime 2>/dev/null)"',
  'printf "SERVE %s\\n" "$(tailscale serve status 2>&1 | tr \'\\n\' \' \' | cut -c1-160)"',
  'printf "METADATA_PUBLIC_IP %s\\n" "$(curl -fsS --max-time 3 http://metadata.tencentyun.com/latest/meta-data/public-ipv4 2>/dev/null | head -c 64)"',
  'printf "HOST_KEY %s\\n" "$(ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub 2>/dev/null | awk \'{print $2}\')"',
  'printf "LISTEN %s\\n" "$(ss -ltnH 2>/dev/null | awk \'{print $4}\' | paste -sd \',\' -)"',
  'printf "DOCKER_TOTAL %s\\n" "$(docker ps --format \'{{.Names}}\' 2>/dev/null | wc -l)"',
  'printf "DOCKER_PLATFORM %s\\n" "$(docker ps --format \'{{.Names}}\' 2>/dev/null | grep -Ec \'scrm|platform-api|platform-worker|optisensus|mastra\' || true)"',
].join('\n')

const TARGET_PATTERN = /^[A-Za-z0-9._-]+@[A-Za-z0-9.:-]+$/u

export function emptySshObservation(target: string, attempted: boolean): SshObservation {
  return {
    attempted,
    target,
    available: false,
    error: null,
    hostname: null,
    tailscaleIp: null,
    os: null,
    kernel: null,
    cpuCount: null,
    memoryTotalMb: null,
    memoryAvailableMb: null,
    swapUsedMb: null,
    diskTotalKb: null,
    diskUsedKb: null,
    diskAvailableKb: null,
    loadAverage: [],
    uptimeSeconds: null,
    serveStatus: null,
    metadataPublicIp: null,
    hostKeyFingerprint: null,
    listenPorts: [],
    dockerRunningCount: null,
    dockerPlatformLikeCount: null,
  }
}

function parseInteger(value: string | undefined): number | null {
  if (value === undefined || value.length === 0) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

function parsePorts(value: string | undefined): number[] {
  if (value === undefined) return []
  const ports = new Set<number>()
  for (const entry of value.split(',')) {
    const index = entry.lastIndexOf(':')
    if (index < 0) continue
    const port = parseInteger(entry.slice(index + 1))
    if (port !== null && port > 0 && port <= 65535) ports.add(port)
  }
  return [...ports].sort((left, right) => left - right)
}

function assignMemory(record: Record<string, string>, out: SshObservation): void {
  const mem = (record.MEM ?? '').split(/\s+/u).map((item) => parseInteger(item))
  if (mem.length >= 2) {
    out.memoryTotalMb = mem[0] ?? null
    out.memoryAvailableMb = mem[1] ?? null
  }
  out.swapUsedMb = parseInteger(record.SWAP)
}

function assignDisk(record: Record<string, string>, out: SshObservation): void {
  const disk = (record.DISK ?? '').split(/\s+/u).map((item) => parseInteger(item))
  if (disk.length >= 3) {
    out.diskTotalKb = disk[0] ?? null
    out.diskUsedKb = disk[1] ?? null
    out.diskAvailableKb = disk[2] ?? null
  }
}

function parseLoadAverage(value: string | undefined): number[] {
  if (value === undefined) return []
  return value
    .split(/\s+/u)
    .filter((item) => item.length > 0)
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item))
}

function assignMetricFields(record: Record<string, string>, out: SshObservation): void {
  assignMemory(record, out)
  assignDisk(record, out)
  out.loadAverage = parseLoadAverage(record.LOAD)
  out.uptimeSeconds = parseInteger(record.UPTIME)
  out.listenPorts = parsePorts(record.LISTEN)
  out.dockerRunningCount = parseInteger(record.DOCKER_TOTAL)
  out.dockerPlatformLikeCount = parseInteger(record.DOCKER_PLATFORM)
}

function parseRecordLines(text: string): Record<string, string> {
  const record: Record<string, string> = {}
  for (const line of text.split(/\r?\n/u)) {
    const index = line.indexOf(' ')
    if (index <= 0) continue
    record[line.slice(0, index)] = line.slice(index + 1).trim()
  }
  return record
}

function textOrNull(record: Record<string, string>, key: string): string | null {
  const value = record[key]
  if (value === undefined) return null
  if (value.length === 0) return null
  return value
}

function redactedTextOrNull(value: string | undefined): string | null {
  if (value === undefined) return null
  if (value.length === 0) return null
  return redactText(value)
}

function ipv4OrNull(value: string | undefined): string | null {
  if (value === undefined) return null
  return isIpv4(value) ? value : null
}

export function parseSshOutput(text: string, target: string): SshObservation {
  const record = parseRecordLines(text)
  const out = emptySshObservation(target, true)
  out.available = true
  out.hostname = textOrNull(record, 'HOSTNAME')
  out.tailscaleIp = textOrNull(record, 'TAILSCALE_IP')
  out.os = textOrNull(record, 'OS')
  out.kernel = textOrNull(record, 'KERNEL')
  out.cpuCount = parseInteger(record.CPU)
  assignMetricFields(record, out)
  out.serveStatus = redactedTextOrNull(record.SERVE)
  out.metadataPublicIp = ipv4OrNull(record.METADATA_PUBLIC_IP)
  out.hostKeyFingerprint = textOrNull(record, 'HOST_KEY')
  return out
}

function sshErrorCode(error: unknown, stderr: string): string {
  const message = `${stderr} ${error instanceof Error ? error.message : ''}`.toLowerCase()
  if (message.includes('permission denied')) return 'SSH_AUTH_DENIED'
  if (message.includes('host key verification failed')) return 'SSH_HOST_KEY_MISMATCH'
  if (message.includes('timed out')) return 'SSH_TIMEOUT'
  if (message.includes('connection refused')) return 'SSH_CONNECTION_REFUSED'
  if (message.includes('no route to host')) return 'SSH_NO_ROUTE'
  return errorCodeOf(error)
}

function runSsh(
  target: string,
  timeoutMs: number,
): Promise<{ ok: boolean; stdout: string; stderr: string; error: unknown }> {
  return new Promise((resolvePromise) => {
    const args = [
      '-o',
      'BatchMode=yes',
      '-o',
      `ConnectTimeout=${Math.max(2, Math.ceil(timeoutMs / 1000))}`,
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      'PasswordAuthentication=no',
      '-o',
      'KbdInteractiveAuthentication=no',
      '-o',
      'IdentitiesOnly=no',
      target,
      REMOTE_READONLY_SCRIPT,
    ]
    execFile(
      'ssh',
      args,
      { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        resolvePromise({ ok: error === null, stdout, stderr, error })
      },
    )
  })
}

export async function observeViaSsh(target: string, timeoutMs = 9000): Promise<SshObservation> {
  if (!TARGET_PATTERN.test(target)) {
    return { ...emptySshObservation(target, false), error: 'INVALID_SSH_TARGET' }
  }
  const result = await runSsh(target, timeoutMs)
  if (!result.ok) {
    const code = sshErrorCode(result.error, result.stderr)
    return {
      ...emptySshObservation(target, true),
      error: code === 'UNKNOWN' ? redactText(shortError(result.error)) : code,
    }
  }
  return parseSshOutput(result.stdout, target)
}
