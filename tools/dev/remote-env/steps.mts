import type { RemoteEntryObservation } from './types.mts'

export function stepHostConfirm(obs: RemoteEntryObservation): string {
  const server = obs.env.serverIp ?? 'TC_PLATFORM_SERVER_IP 所指主机'
  return (
    `确认联调主机：若使用 ${obs.target.deviceName}（${obs.target.deviceIp}），请核对设备实际公网 IP 与本机 .env 的 TC_PLATFORM_SERVER_IP ` +
    `（${server}）并使二者一致（本票未修改 .env）；若使用 ${server}，请提供该主机的只读 SSH（BatchMode）与设备名/私网地址，确认与 ${obs.target.deviceName} 的关系。`
  )
}

export function stepSshReadonly(): string {
  return '在授权范围内提供目标主机的只读 SSH（BatchMode 公钥、已知主机校验），或由管理员执行同等只读核对；不得使用密码、sudo 改写或修改远端。'
}

export function stepPrivateEntry(): string {
  return '为确认的联调实例配置匹配私网域名的 HTTPS 入口（如 tailscale serve --bg 新回环端口，或既有受控反代的新监听与新证书；仅开放联调端口，不得复用或改动既有 443 服务与证书），并将验证通过的地址写入本机 .env 的 TC_PLATFORM_BASE_URL 后重跑只读核对。'
}

export function stepPortConflict(): string {
  return '为联调实例选择目标主机上确认空闲的独立端口，核对其不占用既有服务或数据库、队列端口后再授权部署。'
}

export function stepResource(): string {
  return '在确认主机上调整独立资源余量或选择容量满足的隔离实例，禁止挤占既有服务。'
}

export function stepIdentity(): string {
  return '由授权人员为独立测试空间配置测试服务身份（凭据仅存于环境变量或密钥服务，不进入仓库、证据或命令行），执行带鉴权的只读验收，核对授权、跨应用隔离与 403 场景。'
}

export function stepStorage(): string {
  return '配置限额测试 COS 桶/前缀与独立测试凭据（不进入仓库或证据），按 BASE-008 与 MP-003 契约补跑真实 COS 上传、预签名读取、Range、撤权与清理验收。'
}

export function stepFrame11(): string {
  return '上述主机、私网 HTTPS、测试身份与真实存储条件满足后，由 QA-FRAME 按取帧第 11 票补齐真实跨机 COS 联调记录；条件未满足前仅保留本地模拟结论。'
}
