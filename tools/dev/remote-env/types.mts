export type CheckStatus = 'pass' | 'warn' | 'blocked' | 'fail'

export type EvalSink = {
  add: (id: string, status: CheckStatus, detail: string) => void
  block: (code: string, detail: string, nextStep: string) => void
}

export type CheckResult = {
  id: string
  status: CheckStatus
  detail: string
}

export type Blocker = {
  code: string
  detail: string
  nextStep: string
}

export type RemoteTarget = {
  deviceName: string
  deviceIp: string
}

export type EnvObservation = {
  envFile: string | null
  serverIp: string | null
  serverIpValid: boolean
  baseUrl: string | null
  baseUrlHost: string | null
  baseUrlProblem: string | null
}

export type TailscalePeer = {
  name: string
  dnsName: string
  tailscaleIps: string[]
  online: boolean
  endpointIps: string[]
  relay: string | null
}

export type TailscaleObservation = {
  available: boolean
  cli: string | null
  backendState: string | null
  selfIps: string[]
  peer: TailscalePeer | null
  error: string | null
}

export type PortProbe = {
  host: string
  port: number
  open: boolean
  errorCode: string | null
}

export type TlsObservation = {
  host: string
  port: number
  servername: string | null
  connected: boolean
  protocol: string | null
  certificateValidForHost: boolean
  subjectCommonName: string | null
  subjectAltNames: string[]
  issuer: string | null
  validTo: string | null
  authorizationError: string | null
}

export type SshObservation = {
  attempted: boolean
  target: string
  available: boolean
  error: string | null
  hostname: string | null
  tailscaleIp: string | null
  os: string | null
  kernel: string | null
  cpuCount: number | null
  memoryTotalMb: number | null
  memoryAvailableMb: number | null
  swapUsedMb: number | null
  diskTotalKb: number | null
  diskUsedKb: number | null
  diskAvailableKb: number | null
  loadAverage: number[]
  uptimeSeconds: number | null
  serveStatus: string | null
  metadataPublicIp: string | null
  hostKeyFingerprint: string | null
  listenPorts: number[]
  dockerRunningCount: number | null
  dockerPlatformLikeCount: number | null
}

export type HttpProbe = {
  status: number
  body: Record<string, unknown> | null
  error: string | null
}

export type BaseProbe = {
  attempted: boolean
  baseUrlHost: string | null
  traceId: string
  health: HttpProbe | null
  version: HttpProbe | null
  ready: HttpProbe | null
  identityProbe: HttpProbe | null
}

type AcceptanceObservation = {
  identityVerified: boolean
  storageVerified: boolean
  frame11Verified: boolean
}

export type RemoteEntryObservation = {
  target: RemoteTarget
  env: EnvObservation
  tailscale: TailscaleObservation
  dnsHostname: string | null
  dnsAddresses: string[]
  ports: PortProbe[]
  tls: TlsObservation[]
  ssh: SshObservation
  base: BaseProbe
  acceptance: AcceptanceObservation
}

export type RemoteEntryReport = {
  ticket: 'ENG-ENV'
  generatedAt: string
  status: 'ready' | 'blocked'
  checks: CheckResult[]
  blockers: Blocker[]
  minimalSteps: string[]
  observations: ReportObservation
}

export type ReportObservation = {
  env: {
    envFile: string | null
    serverIp: string | null
    baseUrlHost: string | null
    baseUrlProblem: string | null
  }
  target: RemoteTarget
  tailscale: {
    available: boolean
    backendState: string | null
    peer: TailscalePeer | null
    error: string | null
  }
  dns: {
    hostname: string | null
    addresses: string[]
  }
  ports: PortProbe[]
  tls: Array<Omit<TlsObservation, 'authorizationError'>>
  ssh: SshObservation
  baseProbe: BaseProbe
}
