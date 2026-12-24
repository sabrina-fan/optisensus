import type { EvalSink, PortProbe, RemoteEntryObservation, SshObservation, TlsObservation } from './types.mts'
import {
  stepHostConfirm,
  stepPrivateEntry,
  stepPortConflict,
  stepResource,
  stepSshReadonly,
} from './steps.mts'

const PLATFORM_PORTS = [4000, 4100]

function portSummary(probes: PortProbe[], host: string): string {
  const items = probes
    .filter((probe) => probe.host === host)
    .sort((left, right) => left.port - right.port)
    .map((probe) => `${probe.port}:${probe.open ? '开放' : '关闭'}`)
  return items.length > 0 ? items.join(' ') : '未探测'
}

export function evaluateEnv(obs: RemoteEntryObservation, sink: EvalSink): void {
  if (obs.env.envFile === null) {
    sink.add('env.file', 'blocked', '未找到 .env，可用 --env-file 指定')
    sink.block(
      'ENV_FILE_MISSING',
      '未找到本机 .env，无法识别 TC_PLATFORM_SERVER_IP 与 TC_PLATFORM_BASE_URL',
      '确认本机 .env 路径并用 --env-file 传入；脚本只读取白名单键，不输出其他键值。',
    )
  } else {
    sink.add('env.file', 'pass', `只读取白名单键：${obs.env.envFile}`)
  }
  if (obs.env.serverIp === null) {
    sink.add('env.server_ip', 'fail', '未配置 TC_PLATFORM_SERVER_IP')
    sink.block(
      'SERVER_IP_MISSING',
      '本机 .env 缺少 TC_PLATFORM_SERVER_IP',
      '按已确认的中台服务器公网 IP 填写本机 .env 的 TC_PLATFORM_SERVER_IP（仅用于识别主机）。',
    )
  } else if (!obs.env.serverIpValid) {
    sink.add('env.server_ip', 'fail', `TC_PLATFORM_SERVER_IP=${obs.env.serverIp} 不是合法 IPv4`)
    sink.block(
      'SERVER_IP_INVALID',
      `TC_PLATFORM_SERVER_IP=${obs.env.serverIp} 格式不合法`,
      '将本机 .env 的 TC_PLATFORM_SERVER_IP 修正为合法 IPv4。',
    )
  } else {
    sink.add('env.server_ip', 'pass', `TC_PLATFORM_SERVER_IP=${obs.env.serverIp}`)
  }
  if (obs.env.baseUrlProblem !== null) {
    sink.add('env.base_url', 'blocked', `TC_PLATFORM_BASE_URL：${obs.env.baseUrlProblem}`)
    const missing = obs.env.baseUrlProblem.includes('未配置')
    sink.block(
      missing ? 'BASE_URL_MISSING' : 'BASE_URL_INVALID',
      `TC_PLATFORM_BASE_URL${missing ? ' 未配置' : ` 不合法：${obs.env.baseUrlProblem}`}`,
      missing
        ? stepPrivateEntry()
        : '将本机 .env 的 TC_PLATFORM_BASE_URL 修正为已验证的私网 HTTPS 地址（不得含凭据、查询参数或片段）。',
    )
  } else {
    sink.add(
      'env.base_url',
      'pass',
      `TC_PLATFORM_BASE_URL 已配置（主机 ${obs.env.baseUrlHost ?? '未知'}，HTTPS）`,
    )
  }
}

export function evaluateTailscale(obs: RemoteEntryObservation, sink: EvalSink): void {
  const ts = obs.tailscale
  if (!ts.available) {
    sink.add('tailscale.peer', 'blocked', `Tailscale CLI 不可用：${ts.error ?? 'UNKNOWN'}`)
    sink.block(
      'TAILSCALE_UNAVAILABLE',
      '无法读取本机 Tailscale 状态',
      '确认本机 Tailscale 正在运行且 tailscale status --json 可用（可用 TAILSCALE_BIN 指定可执行文件）。',
    )
    return
  }
  if (ts.peer === null) {
    sink.add(
      'tailscale.peer',
      'blocked',
      `未在 Tailscale 中找到 ${obs.target.deviceName}/${obs.target.deviceIp}`,
    )
    sink.block(
      'TAILSCALE_DEVICE_MISSING',
      `Tailscale 节点列表中缺少 ${obs.target.deviceName}/${obs.target.deviceIp}`,
      '由管理员核对设备名、私网地址与入网状态。',
    )
    return
  }
  const peer = ts.peer
  if (peer.name !== obs.target.deviceName || !peer.tailscaleIps.includes(obs.target.deviceIp)) {
    sink.add(
      'tailscale.peer',
      'fail',
      `Tailscale 节点 ${peer.name}（${peer.tailscaleIps.join(',')}）与目标 ${obs.target.deviceName}/${obs.target.deviceIp} 不一致`,
    )
    sink.block('TAILSCALE_DEVICE_MISMATCH', 'Tailscale 节点身份与目标设备不一致', stepHostConfirm(obs))
    return
  }
  if (!peer.online) {
    sink.add('tailscale.peer', 'blocked', `Tailscale 设备 ${peer.name} 离线`)
    sink.block('TAILSCALE_OFFLINE', `${peer.name} 当前不在线`, '由管理员确认目标设备在线并入网后重试。')
    return
  }
  const endpoint = peer.endpointIps.join(',') || (peer.relay === null ? '无' : `relay ${peer.relay}`)
  sink.add(
    'tailscale.peer',
    'pass',
    `设备 ${peer.name} 在线；私网 ${peer.tailscaleIps.join(',')}；DNS ${peer.dnsName}；直连端点 ${endpoint}`,
  )
}

function endpointMismatch(serverIp: string, endpoints: string[]): boolean {
  return endpoints.length > 0 && !endpoints.includes(serverIp)
}

function endpointList(obs: RemoteEntryObservation): string[] {
  const peer = obs.tailscale.peer
  return peer === null ? [] : peer.endpointIps
}

function unverifiedPublicIpDetail(serverIp: string, endpoints: string[]): string {
  const endpointText = endpoints.join(',') || '无'
  if (endpointMismatch(serverIp, endpoints)) {
    return `未取得设备公网 IP 元数据；Tailscale 直连端点 ${endpointText} 与 TC_PLATFORM_SERVER_IP=${serverIp} 不一致`
  }
  return `未取得设备公网 IP 元数据，无法确认与 TC_PLATFORM_SERVER_IP=${serverIp} 的对应关系`
}

function mismatchPublicIpDetail(
  obs: RemoteEntryObservation,
  serverIp: string,
  metadata: string,
  endpoints: string[],
): string {
  const endpointText = endpoints.join(',') || '无'
  return (
    `TC_PLATFORM_SERVER_IP=${serverIp}；设备 ${obs.target.deviceName}（${obs.target.deviceIp}）元数据公网 IP=${metadata}；` +
    `Tailscale 直连端点=${endpointText}；公网端口 ${portSummary(obs.ports, serverIp)}；设备私网端口 ${portSummary(obs.ports, obs.target.deviceIp)}。` +
    `结论：${serverIp} 与 ${obs.target.deviceName}/${obs.target.deviceIp} 不是同一主机。`
  )
}

function matchedPublicIpDetail(serverIp: string, endpoints: string[]): string {
  const endpointText = endpoints.join(',') || '无'
  const note = endpointMismatch(serverIp, endpoints)
    ? `；Tailscale 直连端点 ${endpointText} 未直接使用该公网 IP（可能经 NAT/EIP）`
    : ''
  return `TC_PLATFORM_SERVER_IP=${serverIp} 与设备公网 IP 元数据一致；直连端点 ${endpointText}${note}`
}

export function evaluatePublicIp(obs: RemoteEntryObservation, sink: EvalSink): void {
  const serverIp = obs.env.serverIp
  if (serverIp === null) {
    sink.add('public_ip.correspondence', 'blocked', '缺少 TC_PLATFORM_SERVER_IP，无法比对公网 IP')
    return
  }
  const metadata = obs.ssh.metadataPublicIp
  const endpoints = endpointList(obs)
  if (metadata === null) {
    sink.add('public_ip.correspondence', 'blocked', unverifiedPublicIpDetail(serverIp, endpoints))
    sink.block(
      'PUBLIC_IP_UNVERIFIED',
      `无法确认 ${obs.target.deviceName}/${obs.target.deviceIp} 与 TC_PLATFORM_SERVER_IP=${serverIp} 的对应关系`,
      stepHostConfirm(obs),
    )
    return
  }
  if (metadata !== serverIp) {
    const detail = mismatchPublicIpDetail(obs, serverIp, metadata, endpoints)
    sink.add('public_ip.correspondence', 'fail', detail)
    sink.block('PUBLIC_IP_MISMATCH', detail, stepHostConfirm(obs))
    return
  }
  sink.add('public_ip.correspondence', 'pass', matchedPublicIpDetail(serverIp, endpoints))
}

function sshIdentityMatches(obs: RemoteEntryObservation): boolean {
  const ssh = obs.ssh
  return ssh.hostname === obs.target.deviceName && ssh.tailscaleIp === obs.target.deviceIp
}

function sshMismatchDetail(obs: RemoteEntryObservation): string {
  const ssh = obs.ssh
  const hostname = ssh.hostname ?? '未知'
  const ip = ssh.tailscaleIp ?? '未知'
  return `SSH 返回 hostname=${hostname}，tailscale ip -4=${ip}，与目标 ${obs.target.deviceName}/${obs.target.deviceIp} 不一致`
}

function sshPassDetail(ssh: SshObservation): string {
  return `只读 SSH ${ssh.target} 成功：hostname=${ssh.hostname}，tailscale ip -4=${ssh.tailscaleIp}，OS=${ssh.os ?? '未知'}，内核=${ssh.kernel ?? '未知'}，主机密钥=${ssh.hostKeyFingerprint ?? '未知'}`
}

export function evaluateHostIdentity(obs: RemoteEntryObservation, sink: EvalSink): void {
  const ssh = obs.ssh
  if (!ssh.attempted) {
    sink.add('host.identity', 'blocked', '未执行远端只读 SSH（使用 --ssh 启用）')
    sink.block('SSH_NOT_ATTEMPTED', '未执行远端只读 SSH 核对', stepSshReadonly())
    return
  }
  if (!ssh.available) {
    const detail = `只读 SSH ${ssh.target} 不可用：${ssh.error ?? 'UNKNOWN'}`
    sink.add('host.identity', 'fail', detail)
    sink.block('SSH_READONLY_UNAVAILABLE', detail, stepSshReadonly())
    return
  }
  if (!sshIdentityMatches(obs)) {
    const detail = sshMismatchDetail(obs)
    sink.add('host.identity', 'fail', detail)
    sink.block('SSH_HOST_MISMATCH', detail, stepHostConfirm(obs))
    return
  }
  sink.add('host.identity', 'pass', sshPassDetail(ssh))
}

export function evaluatePorts(obs: RemoteEntryObservation, sink: EvalSink): void {
  const ssh = obs.ssh
  if (!ssh.available || ssh.listenPorts.length === 0) {
    sink.add('host.ports', 'blocked', '未取得设备监听端口（只读 SSH 不可用或返回为空）')
  } else {
    const conflicts = PLATFORM_PORTS.filter((port) => ssh.listenPorts.includes(port))
    if (conflicts.length > 0) {
      sink.add(
        'host.ports',
        'fail',
        `设备 ${obs.target.deviceIp} 已监听 ${conflicts.join('/')}，与默认联调端口冲突`,
      )
      sink.block('PLATFORM_PORT_CONFLICT', `目标设备端口 ${conflicts.join('/')} 已被占用`, stepPortConflict())
    } else {
      const busy = ssh.listenPorts.filter((port) => ![22, 53].includes(port)).join(',')
      sink.add(
        'host.ports',
        'pass',
        `设备 ${obs.target.deviceIp} 未监听 ${PLATFORM_PORTS.join('/')}（可分配独立联调端口）；已监听端口 ${busy}；容器数 ${ssh.dockerRunningCount ?? '未知'}，SCRM/平台类容器数 ${ssh.dockerPlatformLikeCount ?? '未知'}`,
      )
    }
  }
  if (obs.env.serverIp !== null && obs.env.serverIp !== obs.target.deviceIp) {
    const publicPorts = portSummary(obs.ports, obs.env.serverIp)
    const privatePorts = portSummary(obs.ports, obs.target.deviceIp)
    sink.add(
      'network.port_surface',
      'warn',
      `TC_PLATFORM_SERVER_IP=${obs.env.serverIp} 端口探测：${publicPorts}；设备私网 ${obs.target.deviceIp} 端口探测：${privatePorts}（仅 TCP 握手，未访问既有服务）`,
    )
  }
}

function roundOne(value: number): string {
  return (Math.round(value * 10) / 10).toString()
}

function numberOrZero(value: number | null): number {
  return value === null ? 0 : value
}

function numberText(value: number | null): string {
  return value === null ? '未知' : String(value)
}

function loadText(load: number[]): string {
  return load.join(', ') || '未知'
}

function loadPerCore(ssh: SshObservation, cpu: number): number {
  const load = ssh.loadAverage[0] ?? 0
  return cpu > 0 ? load / cpu : 0
}

function resourcesSufficient(cpu: number, memoryAvailable: number, diskGiB: number): boolean {
  if (cpu < 2) return false
  if (memoryAvailable < 1024) return false
  return diskGiB >= 10
}

function resourceFacts(
  ssh: SshObservation,
): { cpu: number; memoryAvailable: number; diskAvailableKb: number } | null {
  if (!ssh.available) return null
  if (ssh.cpuCount === null) return null
  if (ssh.memoryAvailableMb === null) return null
  if (ssh.diskAvailableKb === null) return null
  return { cpu: ssh.cpuCount, memoryAvailable: ssh.memoryAvailableMb, diskAvailableKb: ssh.diskAvailableKb }
}

function resourceSummary(ssh: SshObservation, cpu: number, memoryAvailable: number, diskGiB: number): string {
  const totalGiB = numberOrZero(ssh.diskTotalKb) / 1024 / 1024
  return (
    `CPU ${cpu} 核；可用内存 ${memoryAvailable} MiB（共 ${numberText(ssh.memoryTotalMb)} MiB，swap 已用 ${numberText(ssh.swapUsedMb)} MiB）；` +
    `根分区剩余 ${roundOne(diskGiB)} GiB（共 ${roundOne(totalGiB)} GiB）；负载 ${loadText(ssh.loadAverage)}（每核 ${roundOne(loadPerCore(ssh, cpu))}）；既有容器 ${numberText(ssh.dockerRunningCount)} 个（SCRM/平台类 ${numberText(ssh.dockerPlatformLikeCount)}）`
  )
}

export function evaluateResources(obs: RemoteEntryObservation, sink: EvalSink): void {
  const ssh = obs.ssh
  const facts = resourceFacts(ssh)
  if (facts === null) {
    sink.add('host.resources', 'blocked', '未取得目标主机 CPU、内存或磁盘数据')
    return
  }
  const diskGiB = facts.diskAvailableKb / 1024 / 1024
  const summary = resourceSummary(ssh, facts.cpu, facts.memoryAvailable, diskGiB)
  if (!resourcesSufficient(facts.cpu, facts.memoryAvailable, diskGiB)) {
    sink.add(
      'host.resources',
      'fail',
      `${summary}；低于最低门槛（2 核 / 1024 MiB 可用内存 / 10 GiB 剩余磁盘）`,
    )
    sink.block('RESOURCE_INSUFFICIENT', '目标主机资源余量不足', stepResource())
    return
  }
  if (loadPerCore(ssh, facts.cpu) >= 0.7) {
    sink.add(
      'host.resources',
      'warn',
      `${summary}；可用但负载偏高，仅适合轻量 API/Worker 联调，不得挤占既有服务，重渲染/批处理需另做容量验收`,
    )
    return
  }
  sink.add('host.resources', 'pass', `${summary}；资源余量满足轻量联调实例起点，正式压测另验`)
}

function findDeviceTls(obs: RemoteEntryObservation): TlsObservation | undefined {
  const bySni = obs.tls.find((item) => item.servername === obs.dnsHostname && item.port === 443)
  if (bySni !== undefined) return bySni
  return obs.tls.find((item) => item.host === obs.target.deviceIp && item.port === 443)
}

function findBaseTls(obs: RemoteEntryObservation, host: string): TlsObservation | undefined {
  return obs.tls.find((item) => item.servername === host || item.host === host)
}

function baseHealthReady(obs: RemoteEntryObservation): boolean {
  if (!obs.base.attempted) return false
  const health = obs.base.health
  if (health === null) return false
  if (health.error !== null) return false
  return health.status === 200
}

function httpsSuccessDetail(obs: RemoteEntryObservation, baseTls: TlsObservation | undefined): string {
  let protocol = '已校验'
  let cert = '由请求校验通过'
  if (baseTls !== undefined) {
    protocol = baseTls.protocol ?? protocol
    const host = baseTls.servername ?? baseTls.host
    cert = `匹配 ${host}`
  }
  return `私网 HTTPS 入口 ${obs.env.baseUrlHost} 可用：/health 200，TLS ${protocol}，证书${cert}`
}

function httpsFailureReason(obs: RemoteEntryObservation, baseTls: TlsObservation | undefined): string {
  const health = obs.base.health
  if (health !== null && health.error !== null) return health.error
  if (baseTls !== undefined && baseTls.authorizationError !== null) return baseTls.authorizationError
  if (health !== null) return `HTTP ${health.status}`
  return 'HTTP 0'
}

function evaluateConfiguredHttps(obs: RemoteEntryObservation, sink: EvalSink, host: string): void {
  const baseTls = findBaseTls(obs, host)
  const healthy = baseHealthReady(obs)
  const certOk = baseTls === undefined ? healthy : baseTls.certificateValidForHost
  if (healthy && certOk) {
    sink.add('private_https', 'pass', httpsSuccessDetail(obs, baseTls))
    return
  }
  const reason = httpsFailureReason(obs, baseTls)
  const detail = `私网 HTTPS 入口 ${host} 不可用：${reason}；服务地址 ${host}`
  sink.add('private_https', 'fail', detail)
  sink.block('PRIVATE_HTTPS_FAILED', detail, stepPrivateEntry())
}

function deviceTlsText(deviceTls: TlsObservation | undefined): string {
  if (deviceTls === undefined) return '未取得设备 443 TLS 信息'
  if (!deviceTls.connected) {
    return `设备 443 TLS 连接失败（${deviceTls.authorizationError ?? 'UNKNOWN'}）`
  }
  const cn = deviceTls.subjectCommonName ?? '无'
  const san = deviceTls.subjectAltNames.join(',') || '无'
  return `设备 443 证书匹配私网域名=${deviceTls.certificateValidForHost}（CN=${cn}，SAN=${san}）`
}

export function evaluatePrivateHttps(obs: RemoteEntryObservation, sink: EvalSink): void {
  const baseUrl = obs.env.baseUrl
  if (baseUrl !== null) {
    const host = obs.env.baseUrlHost ?? baseUrl
    evaluateConfiguredHttps(obs, sink, host)
    return
  }
  const serve = obs.ssh.serveStatus ?? '未取得（只读 SSH 不可用或未执行）'
  const certText = deviceTlsText(findDeviceTls(obs))
  const detail = `未配置私网 HTTPS 入口：Tailscale Serve=${serve}；${certText}`
  sink.add('private_https', 'blocked', detail)
  sink.block('PRIVATE_HTTPS_NOT_CONFIGURED', detail, stepPrivateEntry())
}
