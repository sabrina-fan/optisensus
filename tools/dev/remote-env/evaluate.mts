import type {
  Blocker,
  CheckResult,
  CheckStatus,
  EvalSink,
  RemoteEntryObservation,
  RemoteEntryReport,
  ReportObservation,
  SshObservation,
  TlsObservation,
} from './types.mts'
import { redactText } from './redact.mts'
import {
  evaluateEnv,
  evaluateHostIdentity,
  evaluatePorts,
  evaluatePrivateHttps,
  evaluatePublicIp,
  evaluateResources,
  evaluateTailscale,
} from './host-evaluate.mts'
import { evaluateAcceptance, evaluateServiceProbe } from './service-evaluate.mts'

const MAX_DETAIL = 600

function clean(value: string | null): string | null {
  return value === null ? null : redactText(value).slice(0, MAX_DETAIL)
}

function cleanSsh(ssh: SshObservation): SshObservation {
  return {
    ...ssh,
    target: redactText(ssh.target),
    error: clean(ssh.error),
    hostname: clean(ssh.hostname),
    tailscaleIp: clean(ssh.tailscaleIp),
    os: clean(ssh.os),
    kernel: clean(ssh.kernel),
    serveStatus: clean(ssh.serveStatus),
    metadataPublicIp: clean(ssh.metadataPublicIp),
    hostKeyFingerprint: clean(ssh.hostKeyFingerprint),
  }
}

function cleanTls(item: TlsObservation): Omit<TlsObservation, 'authorizationError'> {
  return {
    host: item.host,
    port: item.port,
    servername: item.servername,
    connected: item.connected,
    protocol: item.protocol,
    certificateValidForHost: item.certificateValidForHost,
    subjectCommonName: clean(item.subjectCommonName),
    subjectAltNames: item.subjectAltNames.map((name) => redactText(name)),
    issuer: clean(item.issuer),
    validTo: clean(item.validTo),
  }
}

function sanitizeBaseProbe(obs: RemoteEntryObservation): ReportObservation['baseProbe'] {
  const base = obs.base
  const cleanProbe = (probe: typeof base.health) => {
    if (probe === null) return null
    return {
      status: probe.status,
      body:
        probe.body === null
          ? null
          : Object.fromEntries(
              Object.entries(probe.body).map(([key, value]) => [
                key,
                typeof value === 'string' ? redactText(value) : value,
              ]),
            ),
      error: clean(probe.error),
    }
  }
  return {
    attempted: base.attempted,
    baseUrlHost: clean(base.baseUrlHost),
    traceId: base.traceId,
    health: cleanProbe(base.health),
    version: cleanProbe(base.version),
    ready: cleanProbe(base.ready),
    identityProbe: cleanProbe(base.identityProbe),
  }
}

function buildReportObservations(obs: RemoteEntryObservation): ReportObservation {
  return {
    env: {
      envFile: clean(obs.env.envFile),
      serverIp: clean(obs.env.serverIp),
      baseUrlHost: clean(obs.env.baseUrlHost),
      baseUrlProblem: clean(obs.env.baseUrlProblem),
    },
    target: { deviceName: obs.target.deviceName, deviceIp: obs.target.deviceIp },
    tailscale: {
      available: obs.tailscale.available,
      backendState: clean(obs.tailscale.backendState),
      peer:
        obs.tailscale.peer === null
          ? null
          : {
              ...obs.tailscale.peer,
              dnsName: redactText(obs.tailscale.peer.dnsName),
              endpointIps: obs.tailscale.peer.endpointIps.map((ip) => redactText(ip)),
              relay: clean(obs.tailscale.peer.relay),
            },
      error: clean(obs.tailscale.error),
    },
    dns: {
      hostname: clean(obs.dnsHostname),
      addresses: obs.dnsAddresses.map((address) => redactText(address)),
    },
    ports: obs.ports,
    tls: obs.tls.map(cleanTls),
    ssh: cleanSsh(obs.ssh),
    baseProbe: sanitizeBaseProbe(obs),
  }
}

export function evaluateRemoteEntry(obs: RemoteEntryObservation): RemoteEntryReport {
  const checks: CheckResult[] = []
  const blockers: Blocker[] = []
  const sink: EvalSink = {
    add: (id: string, status: CheckStatus, detail: string) => {
      checks.push({ id, status, detail: redactText(detail).slice(0, MAX_DETAIL) })
    },
    block: (code: string, detail: string, nextStep: string) => {
      blockers.push({ code, detail: redactText(detail).slice(0, MAX_DETAIL), nextStep })
    },
  }
  evaluateEnv(obs, sink)
  evaluateTailscale(obs, sink)
  evaluatePublicIp(obs, sink)
  evaluateHostIdentity(obs, sink)
  evaluatePorts(obs, sink)
  evaluateResources(obs, sink)
  evaluatePrivateHttps(obs, sink)
  evaluateServiceProbe(obs, sink)
  evaluateAcceptance(obs, sink)
  const minimalSteps = [...new Set(blockers.map((item) => item.nextStep))]
  return {
    ticket: 'ENG-ENV',
    generatedAt: new Date().toISOString(),
    status: blockers.length === 0 ? 'ready' : 'blocked',
    checks,
    blockers,
    minimalSteps,
    observations: buildReportObservations(obs),
  }
}
