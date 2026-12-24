#!/usr/bin/env node
import { resolve } from 'node:path'
import { probePlatformBase } from './remote-env/base-probe.mts'
import { isIpv4, loadEnvObservation } from './remote-env/env-file.mts'
import { evaluateRemoteEntry } from './remote-env/evaluate.mts'
import { probePorts, probeTls, observeTailscale, resolveHost } from './remote-env/local-observe.mts'
import { emptySshObservation, observeViaSsh } from './remote-env/ssh-observe.mts'
import type {
  PortProbe,
  RemoteEntryReport,
  RemoteEntryObservation,
  RemoteTarget,
  TlsObservation,
} from './remote-env/types.mts'

type Options = {
  envFile?: string
  baseUrl?: string
  deviceName: string
  deviceIp: string
  sshTarget: string
  tailscaleBin?: string
  ssh: boolean
}

const DEFAULT_DEVICE_NAME = 'VM-0-4-ubuntu'
const DEFAULT_DEVICE_IP = '100.84.182.71'
const PROBE_PORTS = [22, 443, 4000, 4100, 12146]

class CliError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CliError'
  }
}

function usage(): string {
  return [
    '用法: node tools/dev/remote-env.mts [options]',
    '只读核对 ENG-ENV 远端测试入口：本机 .env、Tailscale、DNS、TCP/TLS 与可选只读 SSH。',
    '不写入远端，不部署，不重启，不使用 sudo，不读取或输出密钥/令牌，不访问既有服务 HTTP 接口。',
    '选项:',
    `  --env-file <path>        指定 .env（默认依次查找工作树与主仓 .env）`,
    '  --base-url <url>         覆盖 TC_PLATFORM_BASE_URL（仅允许无凭据的 HTTPS 地址）',
    `  --device-name <name>     Tailscale 设备名（默认 ${DEFAULT_DEVICE_NAME}）`,
    `  --device-ip <ip>         设备私网 IPv4（默认 ${DEFAULT_DEVICE_IP}）`,
    '  --ssh                    启用固定白名单只读 SSH 核对（BatchMode、已知主机校验）',
    '  --ssh-target <user@host> 只读 SSH 目标（默认 root@<device-ip>）',
    '  --tailscale-bin <path>   指定 tailscale 可执行文件',
    '  --help                   显示帮助',
    '退出码：0 表示仅只读项全部通过且无验收缺口；1 表示存在阻断或缺口；2 表示参数错误。',
  ].join('\n')
}

type OptionSetter = (options: Options, value: string) => void

const VALUE_OPTIONS: Record<string, OptionSetter | undefined> = {
  'env-file': (options, value) => {
    options.envFile = value
  },
  'base-url': (options, value) => {
    options.baseUrl = value
  },
  'device-name': (options, value) => {
    options.deviceName = value
  },
  'device-ip': (options, value) => {
    options.deviceIp = value
  },
  'ssh-target': (options, value) => {
    options.sshTarget = value
  },
  'tailscale-bin': (options, value) => {
    options.tailscaleBin = value
  },
}

function takeValue(argv: string[], index: number, option: string): { value: string; next: number } {
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('--')) throw new CliError(`${option} 缺少取值`)
  return { value, next: index + 1 }
}

function parseOptions(argv: string[]): Options | null {
  const options: Options = {
    deviceName: DEFAULT_DEVICE_NAME,
    deviceIp: DEFAULT_DEVICE_IP,
    sshTarget: '',
    ssh: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? ''
    if (token === '--help') return null
    if (token === '-h') return null
    if (token === '--ssh') {
      options.ssh = true
      continue
    }
    const setter = VALUE_OPTIONS[token.slice(2)]
    if (setter === undefined) throw new CliError(`未知选项 ${token.slice(0, 40)}`)
    const { value, next } = takeValue(argv, index, token)
    index = next
    setter(options, value)
  }
  if (!isIpv4(options.deviceIp)) throw new CliError('--device-ip 须为合法 IPv4')
  if (!/^[A-Za-z0-9._-]+$/u.test(options.deviceName)) throw new CliError('--device-name 含非法字符')
  if (options.sshTarget.length === 0) options.sshTarget = `root@${options.deviceIp}`
  return options
}

function uniqueTargets(target: RemoteTarget, serverIp: string | null): string[] {
  const hosts = [target.deviceIp]
  if (serverIp !== null && serverIp !== target.deviceIp) hosts.push(serverIp)
  return hosts
}

async function observePorts(target: RemoteTarget, serverIp: string | null): Promise<PortProbe[]> {
  const requests = uniqueTargets(target, serverIp).flatMap((host) =>
    PROBE_PORTS.map((port) => ({ host, port })),
  )
  return probePorts(requests)
}

function tlsRequestForBase(
  baseUrl: string | null,
): { host: string; port: number; servername: string | null } | null {
  if (baseUrl === null) return null
  try {
    const url = new URL(baseUrl)
    const port = url.port.length > 0 ? Number(url.port) : 443
    return { host: url.hostname, port, servername: isIpv4(url.hostname) ? null : url.hostname }
  } catch {
    return null
  }
}

async function observeTls(
  target: RemoteTarget,
  dnsHostname: string | null,
  baseUrl: string | null,
): Promise<TlsObservation[]> {
  const requests: Array<{ host: string; port: number; servername: string | null }> = [
    {
      host: target.deviceIp,
      port: 443,
      servername: dnsHostname !== null && !isIpv4(dnsHostname) ? dnsHostname : null,
    },
  ]
  const base = tlsRequestForBase(baseUrl)
  if (base !== null) requests.push(base)
  const seen = new Set<string>()
  const unique = requests.filter((item) => {
    const key = `${item.host}:${item.port}:${item.servername ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return Promise.all(unique.map((item) => probeTls(item.host, item.port, item.servername)))
}

async function collect(options: Options, repoRoot: string): Promise<RemoteEntryObservation> {
  const env = loadEnvObservation(repoRoot, options.envFile, options.baseUrl)
  const target: RemoteTarget = { deviceName: options.deviceName, deviceIp: options.deviceIp }
  const tailscale = await observeTailscale(target, options.tailscaleBin ?? process.env.TAILSCALE_BIN)
  const dnsHostname = tailscale.peer?.dnsName ?? null
  const dnsAddresses = dnsHostname === null ? [] : await resolveHost(dnsHostname)
  const [ports, tls, ssh, base] = await Promise.all([
    observePorts(target, env.serverIp),
    observeTls(target, dnsHostname, env.baseUrl),
    options.ssh
      ? observeViaSsh(options.sshTarget)
      : Promise.resolve(emptySshObservation(options.sshTarget, false)),
    probePlatformBase(env.baseUrl),
  ])
  return {
    target,
    env,
    tailscale,
    dnsHostname,
    dnsAddresses,
    ports,
    tls,
    ssh,
    base,
    acceptance: { identityVerified: false, storageVerified: false, frame11Verified: false },
  }
}

function printReport(report: RemoteEntryReport): void {
  console.log(JSON.stringify(report, null, 2))
}

async function main(): Promise<void> {
  let options: Options | null
  try {
    options = parseOptions(process.argv.slice(2))
  } catch (error) {
    console.error(`ERROR ARGUMENT_INVALID: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
    return
  }
  if (options === null) {
    console.log(usage())
    return
  }
  const repoRoot = resolve(import.meta.dirname, '../..')
  const observation = await collect(options, repoRoot)
  const report = evaluateRemoteEntry(observation)
  printReport(report)
  if (report.status !== 'ready') process.exitCode = 1
}

await main()
