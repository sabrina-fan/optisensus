import { createServer } from 'node:net'
import { expect, test } from 'vitest'
import { probePort, parseTailscaleStatus } from './local-observe.mts'
import { parseSshOutput, REMOTE_READONLY_SCRIPT } from './ssh-observe.mts'
import { SYNTH } from './fixtures.mts'

test('解析 Tailscale 状态仅提取选中字段且不外泄节点密钥', () => {
  const payload = {
    BackendState: 'Running',
    Self: { TailscaleIPs: ['100.64.0.1'], Key: 'synthetic-self-node-key' },
    Peer: {
      syntheticKey: {
        HostName: SYNTH.deviceName,
        DNSName: `${SYNTH.dnsName}.`,
        TailscaleIPs: [SYNTH.deviceIp],
        Online: true,
        CurAddr: `${SYNTH.serverIp}:41641`,
        Relay: 'sea',
        PublicKey: 'synthetic-peer-node-key',
      },
    },
  }
  const observed = parseTailscaleStatus(JSON.stringify(payload), {
    deviceName: SYNTH.deviceName,
    deviceIp: SYNTH.deviceIp,
  })
  expect(observed.available).toBe(true)
  expect(observed.peer).toMatchObject({
    name: SYNTH.deviceName,
    dnsName: SYNTH.dnsName,
    online: true,
    endpointIps: [SYNTH.serverIp],
  })
  expect(JSON.stringify(observed)).not.toContain('synthetic-peer-node-key')
  const missing = parseTailscaleStatus(JSON.stringify({ BackendState: 'Running', Peer: {} }), {
    deviceName: SYNTH.deviceName,
    deviceIp: SYNTH.deviceIp,
  })
  expect(missing.peer).toBeNull()
})

test('解析只读 SSH 输出并保留资源与端口摘要', () => {
  const text = [
    `HOSTNAME ${SYNTH.deviceName}`,
    `TAILSCALE_IP ${SYNTH.deviceIp}`,
    'OS Ubuntu 24.04 synthetic',
    'KERNEL 6.8.0-synthetic',
    'CPU 4',
    'MEM 8192 4096',
    'SWAP 12',
    'DISK 104857600 41943040 62914560',
    'LOAD 0.50 0.40 0.30',
    'UPTIME 1000',
    'SERVE No serve config',
    `METADATA_PUBLIC_IP ${SYNTH.serverIp}`,
    'HOST_KEY SHA256:synthetic-host-key',
    'LISTEN 0.0.0.0:443,127.0.0.1:3000,[::]:22',
    'DOCKER_TOTAL 2',
    'DOCKER_PLATFORM 0',
  ].join('\n')
  const ssh = parseSshOutput(text, `root@${SYNTH.deviceIp}`)
  expect(ssh.available).toBe(true)
  expect(ssh.hostname).toBe(SYNTH.deviceName)
  expect(ssh.memoryAvailableMb).toBe(4096)
  expect(ssh.listenPorts).toEqual([22, 3000, 443].sort((left, right) => left - right))
  expect(ssh.dockerPlatformLikeCount).toBe(0)
})

test('SSH 只读命令清单不包含写入或提权动作', () => {
  const forbidden = [
    'sudo',
    'rm ',
    'mv ',
    'cp ',
    'chmod',
    'chown',
    'systemctl',
    'service ',
    'docker restart',
    'docker stop',
    'docker rm',
    'tee ',
    ' > ',
  ]
  for (const token of forbidden) expect(REMOTE_READONLY_SCRIPT).not.toContain(token)
})

test('TCP 端口探测区分开放与关闭端口', async () => {
  const server = createServer()
  const closedCandidate = createServer()
  await new Promise<void>((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise()))
  await new Promise<void>((resolvePromise) => closedCandidate.listen(0, '127.0.0.1', () => resolvePromise()))
  const address = server.address()
  const closedAddress = closedCandidate.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  const closedPort = typeof closedAddress === 'object' && closedAddress !== null ? closedAddress.port : 0
  await new Promise<void>((resolvePromise) => closedCandidate.close(() => resolvePromise()))
  try {
    expect(await probePort('127.0.0.1', port)).toMatchObject({ open: true, errorCode: null })
    expect((await probePort('127.0.0.1', closedPort)).open).toBe(false)
  } finally {
    await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
  }
})
