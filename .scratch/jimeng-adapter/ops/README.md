# 04 OPS-JIMENG-TUNNEL 离线草案

仅用于审阅。暂按 Mac Mini 发起、launchd 托管准备。方向、运行方式、服务身份、主机和端口均待确认。01～03、网络与合规放行、安装授权仍是联调前置条件。部署前另行展示差异与命令。

## 离线复核

在本目录运行以下合成样例。每条限时 10 秒，仅使用标准库，生成器只向标准输出写 plist。校验器解析生成结果，核对完整参数与重启策略，并拒绝端口夹带地址、通配符、越界值和选项注入。无需 SSH、DNS、配置或凭据。

```sh
rtk proxy perl -e 'alarm 10; exec @ARGV' python3 -B check.py
rtk proxy perl -e 'alarm 10; exec @ARGV' python3 -B tunnel.py --host ubuntu.invalid --user relay --ssh-port 2222 --remote-port 18081 --hub-port 18080
```

`host` 和 `user` 指 Ubuntu SSH 主机和用户，`ssh-port` 是 SSH 入口。示例中 Ubuntu 的 MP-005 仅允许精确 origin `http://127.0.0.1:18081`（remote-port），通过反向转发到 Mac Mini 的 `127.0.0.1:18080`（hub-port）。两个监听地址均不可参数化。禁止公网、其他网卡、IPv6 通配监听和额外代理转发。

## 获授权后才能执行的检查

1. 先确认 Mac hub 实际只监听 IPv4 回环。核对 Ubuntu 对专用用户生效的 sshd 配置及 Match 覆盖。要求 `GatewayPorts clientspecified` 配合 `PermitListen 127.0.0.1:18081`（换成批准端口）和 `AllowTcpForwarding remote`，限定专用身份，禁止其他转发途径。禁止 `GatewayPorts yes`，它可能强制通配绑定。策略未知或不满足时禁止启动。客户端参数无法证明服务端绑定。
2. 模板用 `-F /dev/null` 隔离继承的转发配置。服务身份须预先具备经核验的主机信任与非交互认证。禁止把秘密写入参数、plist 或日志。仅记录必要错误，按运维策略限制保留。确认自启域，用户 LaunchAgent 依赖登录，开机无人登录场景须另审服务身份与启动方式。
3. 启用业务前核验两端实际监听和端口归属，确认其他主机不可访问，异常立即回滚。Ubuntu 同网络命名空间经指定回环访问 /health，分别检查存活、ready、登录、并发上限和拒绝状态。其余 origin 仍拒绝。
4. 端口冲突应使 SSH 退出。静默断线时按 15 秒间隔、连续 3 次无响应检测，前台 SSH 退出后由 launchd 重启，30 秒节流，非固定恢复时限。持续失败应停用排查。单独停 hub 时 SSH 可能仍在线，须独立检查 /health。恢复后按 biz_id/job_id 查单、归档，未知结果留待人工确认，禁止重提或切换模型。

## 回滚预案（未执行）

1. 暂停新请求，撤下受控发布，保留在途任务标识。发现暴露立即切断隧道并隔离端口。
2. 在实际注册域卸载 `local.jimeng.reverse` 并移除本次自启项，避免仅杀 SSH 后被拉起。确认进程不再重启、Ubuntu 映射端口消失，Mac hub 保持回环。残留监听先核实归属再处理。
3. 按变更前记录恢复模型配置、精确出站例外与专用 SSH 策略，撤销本次专用授权和 MP-005 加密凭据，核验旧凭据失效。若有泄露风险同步轮换 hub 密钥。不得覆盖其他路由。
4. 核对范围外不可见、原有路由正常，记录脱敏结果。停止隧道不会取消云端任务，恢复授权后继续对账。
