import { execFile } from 'node:child_process'
import {
  connect as tlsConnect,
  checkServerIdentity,
  type ConnectionOptions,
  type PeerCertificate,
  type TLSSocket,
} from 'node:tls'
import { lookup } from 'node:dns/promises'
import { accessSync, constants } from 'node:fs'
import { createConnection, type Socket } from 'node:net'
import { errorCodeOf, redactText } from './redact.mts'
import { isIpv4 } from './env-file.mts'
import type {
  PortProbe,
  RemoteTarget,
  TailscaleObservation,
  TailscalePeer,
  TlsObservation,
} from './types.mts'

type CliResult = { ok: boolean; stdout: string; stderr: string; errorCode: string | null }
type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : null
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0)
}

function firstString(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return stringValue(value[0])
  return null
}

function runCli(file: string, args: string[], timeoutMs: number): Promise<CliResult> {
  return new Promise((resolvePromise) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        resolvePromise({
          ok: error === null,
          stdout,
          stderr,
          errorCode: error === null ? null : errorCodeOf(error),
        })
      },
    )
  })
}

function usableBinary(path: string): boolean {
  if (!path.includes('/')) return true
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function findTailscaleCli(override: string | undefined): string {
  const candidates = [
    override,
    '/opt/homebrew/opt/tailscale/bin/tailscale',
    '/usr/local/bin/tailscale',
    'tailscale',
  ]
  for (const candidate of candidates) {
    if (candidate !== undefined && candidate.length > 0 && usableBinary(candidate)) return candidate
  }
  return 'tailscale'
}

function endpointHost(raw: string): string | null {
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']')
    return end > 1 ? raw.slice(1, end) : null
  }
  const index = raw.lastIndexOf(':')
  return index > 0 ? raw.slice(0, index) : raw
}

function collectEndpointIps(peer: JsonRecord): string[] {
  const out = new Set<string>()
  const curAddr = stringValue(peer.CurAddr)
  if (curAddr !== null) {
    const host = endpointHost(curAddr)
    if (host !== null) out.add(host)
  }
  for (const endpoint of stringArray(peer.Endpoints)) {
    const host = endpointHost(endpoint)
    if (host !== null) out.add(host)
  }
  return [...out]
}

function parsePeer(raw: JsonRecord): TailscalePeer {
  return {
    name: stringValue(raw.HostName) ?? '',
    dnsName: (stringValue(raw.DNSName) ?? '').replace(/\.$/u, ''),
    tailscaleIps: stringArray(raw.TailscaleIPs),
    online: raw.Online === true,
    endpointIps: collectEndpointIps(raw),
    relay: stringValue(raw.Relay),
  }
}

export function parseTailscaleStatus(text: string, target: RemoteTarget): TailscaleObservation {
  const base: TailscaleObservation = {
    available: false,
    cli: null,
    backendState: null,
    selfIps: [],
    peer: null,
    error: null,
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    return { ...base, error: 'tailscale status --json 返回非 JSON 内容' }
  }
  const root = asRecord(parsed)
  if (root === null) return { ...base, error: 'tailscale status --json 返回结构不合法' }
  const self = asRecord(root.Self) ?? {}
  const peers = asRecord(root.Peer) ?? {}
  const candidates = Object.values(peers)
    .map((value) => asRecord(value))
    .filter((value): value is JsonRecord => value !== null)
    .map((value) => parsePeer(value))
  const peer =
    candidates.find(
      (item) => item.name === target.deviceName && item.tailscaleIps.includes(target.deviceIp),
    ) ??
    candidates.find((item) => item.name === target.deviceName) ??
    candidates.find((item) => item.tailscaleIps.includes(target.deviceIp)) ??
    null
  return {
    available: true,
    cli: null,
    backendState: stringValue(root.BackendState),
    selfIps: stringArray(self.TailscaleIPs),
    peer,
    error: null,
  }
}

export async function observeTailscale(
  target: RemoteTarget,
  binaryOverride: string | undefined,
): Promise<TailscaleObservation> {
  const cli = findTailscaleCli(binaryOverride)
  const result = await runCli(cli, ['status', '--json'], 8000)
  if (!result.ok) {
    return {
      available: false,
      cli,
      backendState: null,
      selfIps: [],
      peer: null,
      error: redactText(result.errorCode === null ? result.stderr : `${result.errorCode}: ${result.stderr}`),
    }
  }
  const parsed = parseTailscaleStatus(result.stdout, target)
  return { ...parsed, cli }
}

export async function resolveHost(hostname: string): Promise<string[]> {
  try {
    const entries = await lookup(hostname, { all: true })
    return [...new Set(entries.map((entry) => entry.address))]
  } catch {
    return []
  }
}

export function probePort(host: string, port: number, timeoutMs = 2500): Promise<PortProbe> {
  return new Promise((resolvePromise) => {
    let settled = false
    let socket: Socket | undefined
    const finish = (open: boolean, errorCode: string | null) => {
      if (settled) return
      settled = true
      socket?.destroy()
      resolvePromise({ host, port, open, errorCode })
    }
    socket = createConnection({ host, port })
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true, null))
    socket.once('timeout', () => finish(false, 'TIMEOUT'))
    socket.once('error', (error) => finish(false, errorCodeOf(error)))
  })
}

export async function probePorts(requests: Array<{ host: string; port: number }>): Promise<PortProbe[]> {
  return Promise.all(requests.map((request) => probePort(request.host, request.port)))
}

function parseSanText(raw: string | undefined): string[] {
  if (raw === undefined) return []
  const out: string[] = []
  for (const match of raw.matchAll(/DNS:([^,\s]+)/gu)) {
    if (match[1] !== undefined) out.push(match[1])
  }
  return out
}

function emptyTls(host: string, port: number, servername: string | null): TlsObservation {
  return {
    host,
    port,
    servername,
    connected: false,
    protocol: null,
    certificateValidForHost: false,
    subjectCommonName: null,
    subjectAltNames: [],
    issuer: null,
    validTo: null,
    authorizationError: null,
  }
}

function tlsCertificateFields(record: Record<string, unknown>): {
  subjectCommonName: string | null
  subjectAltNames: string[]
  issuer: string | null
  validTo: string | null
} {
  const subject = asRecord(record.subject) ?? {}
  const issuer = asRecord(record.issuer) ?? {}
  return {
    subjectCommonName: firstString(subject.CN),
    subjectAltNames: parseSanText(stringValue(record.subjectaltname) ?? undefined),
    issuer: firstString(issuer.O) ?? firstString(issuer.CN),
    validTo: stringValue(record.valid_to),
  }
}

function tlsObservationFromSocket(
  base: TlsObservation,
  active: TLSSocket,
  host: string,
  servername: string | null,
): TlsObservation {
  const cert: PeerCertificate = active.getPeerCertificate()
  const record = asRecord(cert) ?? {}
  const checkHost = servername ?? host
  const identityError = checkServerIdentity(checkHost, cert)
  const authorized = active.authorized === true && identityError === undefined
  const authorizationError = authorized ? null : (stringValue(active.authorizationError) ?? 'CERT_INVALID')
  return {
    ...base,
    connected: true,
    protocol: active.getProtocol() ?? null,
    certificateValidForHost: authorized,
    ...tlsCertificateFields(record),
    authorizationError,
  }
}

export function probeTls(
  host: string,
  port: number,
  servername: string | null,
  timeoutMs = 4000,
): Promise<TlsObservation> {
  const base = emptyTls(host, port, servername)
  return new Promise((resolvePromise) => {
    let settled = false
    let socket: TLSSocket | undefined
    const finish = (value: TlsObservation) => {
      if (settled) return
      settled = true
      socket?.destroy()
      resolvePromise(value)
    }
    const options: ConnectionOptions = { host, port, rejectUnauthorized: false }
    if (servername !== null && !isIpv4(servername)) options.servername = servername
    socket = tlsConnect(options, () => {
      const active = socket
      if (active === undefined) return
      finish(tlsObservationFromSocket(base, active, host, servername))
    })
    socket.setTimeout(timeoutMs)
    socket.once('timeout', () => finish({ ...base, authorizationError: 'TIMEOUT' }))
    socket.once('error', (error) => finish({ ...base, authorizationError: errorCodeOf(error) }))
  })
}
