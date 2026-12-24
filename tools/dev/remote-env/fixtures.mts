import { SYNTHETIC_TRACE_ID } from './base-probe.mts'
import { emptySshObservation } from './ssh-observe.mts'
import type {
  BaseProbe,
  PortProbe,
  RemoteEntryObservation,
  SshObservation,
  TailscaleObservation,
  TlsObservation,
} from './types.mts'

export const SYNTH = {
  deviceName: 'vm-synthetic-01',
  deviceIp: '10.0.0.8',
  serverIp: '203.0.113.10',
  devicePublicIp: '198.51.100.99',
  dnsName: 'vm-synthetic-01.tail-synthetic.ts.net',
  baseHost: 'platform-synthetic.tail-synthetic.ts.net',
} as const

export function syntheticSsh(overrides: Partial<SshObservation> = {}): SshObservation {
  return {
    ...emptySshObservation(`root@${SYNTH.deviceIp}`, true),
    available: true,
    hostname: SYNTH.deviceName,
    tailscaleIp: SYNTH.deviceIp,
    os: 'Ubuntu 24.04 synthetic',
    kernel: '6.8.0-synthetic',
    cpuCount: 4,
    memoryTotalMb: 8192,
    memoryAvailableMb: 4096,
    swapUsedMb: 0,
    diskTotalKb: 100 * 1024 * 1024,
    diskUsedKb: 40 * 1024 * 1024,
    diskAvailableKb: 60 * 1024 * 1024,
    loadAverage: [0.5, 0.4, 0.3],
    uptimeSeconds: 1000,
    serveStatus: 'No serve config',
    metadataPublicIp: SYNTH.devicePublicIp,
    hostKeyFingerprint: 'SHA256:synthetic-host-key',
    listenPorts: [22, 80, 443],
    dockerRunningCount: 2,
    dockerPlatformLikeCount: 0,
    ...overrides,
  }
}

function syntheticTailscale(overrides: Partial<TailscaleObservation> = {}): TailscaleObservation {
  return {
    available: true,
    cli: 'tailscale',
    backendState: 'Running',
    selfIps: ['100.64.0.1'],
    peer: {
      name: SYNTH.deviceName,
      dnsName: SYNTH.dnsName,
      tailscaleIps: [SYNTH.deviceIp, 'fd00:115c:a1e0::1'],
      online: true,
      endpointIps: [SYNTH.devicePublicIp],
      relay: 'sea',
    },
    error: null,
    ...overrides,
  }
}

function syntheticPorts(): PortProbe[] {
  const ports = [22, 443, 4000, 4100, 12146]
  const serverOpen = new Set(ports)
  const deviceOpen = new Set([22, 443])
  return [
    ...ports.map((port) => ({
      host: SYNTH.deviceIp,
      port,
      open: deviceOpen.has(port),
      errorCode: deviceOpen.has(port) ? null : 'ECONNREFUSED',
    })),
    ...ports.map((port) => ({
      host: SYNTH.serverIp,
      port,
      open: serverOpen.has(port),
      errorCode: serverOpen.has(port) ? null : 'ECONNREFUSED',
    })),
  ]
}

export function syntheticTls(
  host: string,
  servername: string,
  valid: boolean,
  overrides: Partial<TlsObservation> = {},
): TlsObservation {
  return {
    host,
    port: 443,
    servername,
    connected: true,
    protocol: 'TLSv1.3',
    certificateValidForHost: valid,
    subjectCommonName: valid ? servername : 'existing-synthetic.example',
    subjectAltNames: [valid ? servername : 'existing-synthetic.example'],
    issuer: 'Synthetic CA',
    validTo: 'Jan  1 00:00:00 2027 GMT',
    authorizationError: valid ? null : 'ERR_TLS_CERT_ALTNAME_INVALID',
    ...overrides,
  }
}

function syntheticBase(healthy: boolean): BaseProbe {
  const common = { attempted: true, baseUrlHost: SYNTH.baseHost, traceId: SYNTHETIC_TRACE_ID }
  if (healthy) {
    return {
      ...common,
      health: { status: 200, body: { status: 'ok' }, error: null },
      version: {
        status: 200,
        body: {
          service: 'platform-api',
          version: '0.1.0',
          commit: 'synthetic1234567890abcdef',
          releaseId: 'synthetic-release',
          dirty: false,
          builtAt: '2026-12-24T00:00:00.000Z',
        },
        error: null,
      },
      ready: {
        status: 200,
        body: { status: 'ready', workerReady: true, traceId: SYNTHETIC_TRACE_ID },
        error: null,
      },
      identityProbe: {
        status: 401,
        body: { code: 'SERVICE_UNAUTHORIZED', message: '服务身份令牌无效' },
        error: null,
      },
    }
  }
  return {
    ...common,
    health: { status: 503, body: { status: 'unavailable' }, error: null },
    version: { status: 0, body: null, error: 'ECONNREFUSED' },
    ready: {
      status: 503,
      body: { status: 'not_ready', workerReady: false, traceId: SYNTHETIC_TRACE_ID },
      error: null,
    },
    identityProbe: { status: 0, body: null, error: 'ECONNREFUSED' },
  }
}

export function blockedObservation(): RemoteEntryObservation {
  return {
    target: { deviceName: SYNTH.deviceName, deviceIp: SYNTH.deviceIp },
    env: {
      envFile: '/tmp/synthetic.env',
      serverIp: SYNTH.serverIp,
      serverIpValid: true,
      baseUrl: null,
      baseUrlHost: null,
      baseUrlProblem: 'TC_PLATFORM_BASE_URL 未配置',
    },
    tailscale: syntheticTailscale(),
    dnsHostname: SYNTH.dnsName,
    dnsAddresses: [SYNTH.deviceIp],
    ports: syntheticPorts(),
    tls: [syntheticTls(SYNTH.deviceIp, SYNTH.dnsName, false)],
    ssh: syntheticSsh(),
    base: {
      attempted: false,
      baseUrlHost: null,
      traceId: SYNTHETIC_TRACE_ID,
      health: null,
      version: null,
      ready: null,
      identityProbe: null,
    },
    acceptance: { identityVerified: false, storageVerified: false, frame11Verified: false },
  }
}

export function readyObservation(): RemoteEntryObservation {
  const baseUrl = `https://${SYNTH.baseHost}`
  const serverIp = SYNTH.devicePublicIp
  const baseTailscale = syntheticTailscale()
  const peer = baseTailscale.peer
  return {
    target: { deviceName: SYNTH.deviceName, deviceIp: SYNTH.deviceIp },
    env: {
      envFile: '/tmp/synthetic.env',
      serverIp,
      serverIpValid: true,
      baseUrl,
      baseUrlHost: SYNTH.baseHost,
      baseUrlProblem: null,
    },
    tailscale:
      peer === null ? baseTailscale : { ...baseTailscale, peer: { ...peer, endpointIps: [serverIp] } },
    dnsHostname: SYNTH.dnsName,
    dnsAddresses: [SYNTH.deviceIp],
    ports: syntheticPorts(),
    tls: [
      syntheticTls(SYNTH.baseHost, SYNTH.baseHost, true),
      syntheticTls(SYNTH.deviceIp, SYNTH.dnsName, false),
    ],
    ssh: syntheticSsh({ metadataPublicIp: serverIp }),
    base: syntheticBase(true),
    acceptance: { identityVerified: true, storageVerified: true, frame11Verified: true },
  }
}
