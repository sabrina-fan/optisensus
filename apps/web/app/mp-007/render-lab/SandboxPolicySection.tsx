import { LAB_SANDBOX_POLICY } from './render-lab-model.ts'
import styles from './SandboxPolicySection.module.css'
import sharedStyles from './RenderLab.module.css'

const CLEANUP_RULES = [
  { case: '成功', action: '校验输入未变与成片规格后原子 rename 发布，清理暂存与临时目录' },
  { case: '失败', action: '捕获诊断后清理暂存、暂存发布点与临时目录，不覆盖已有成片' },
  { case: '超时', action: '终止渲染进程组，清理暂存与临时目录，不发布残片' },
] as const

const REJECT_RULES = [
  { axis: 'AST', rule: '固定导入前缀、白名单标签/属性、禁止标识符与外联字符串、仅导出 Creative/CaptionArt' },
  {
    axis: '路径',
    rule: '相对输入路径、禁 .. 与绝对路径、realpath 校验防符号链接越界；输出不得落入输入或暂存目录',
  },
  { axis: '环境变量', rule: '子进程仅注入 8 项白名单变量；不继承宿主环境，清除平台凭据' },
  { axis: '外联', rule: 'Docker --network=none + CDP Fetch 拦截仅放行 data:/about:；任何外连记录并拒绝' },
  {
    axis: '版本/规格',
    rule: '校验配方与模板版本、字体、帧数、音轨、输入 sha256/大小/类型与成片 ffprobe 规格',
  },
] as const

function PolicySummary() {
  const policy = LAB_SANDBOX_POLICY
  return (
    <div
      className={sharedStyles.result}
      data-testid="render-sandbox-panel"
      data-profile={policy.profile}
      data-network={policy.network.mode}
      data-env-inherit={String(policy.env.inheritHost)}
      data-credentials={policy.env.platformCredentials}
      data-rootfs={policy.filesystem.rootfs}
      data-cleanup={policy.filesystem.scratchCleanup}
      data-publish={policy.tempFiles.publish}
      data-cdp-guard={String(policy.network.cdpRequestGuard)}
    >
      <dl className={styles.kvWide}>
        <div>
          <dt>网络</dt>
          <dd>
            {policy.network.mode} · 放行 {policy.network.allowlist.join(', ')} · 拦截全部外部请求
          </dd>
        </div>
        <div>
          <dt>环境变量</dt>
          <dd>
            仅 {policy.env.allowlist.join(', ')}；不继承宿主，平台凭据 {policy.env.platformCredentials}
          </dd>
        </div>
        <div>
          <dt>文件系统</dt>
          <dd>
            根 {policy.filesystem.rootfs} · 输入 {policy.filesystem.inputs} · 输出 {policy.filesystem.outputs}{' '}
            · 临时目录 {policy.filesystem.scratchCleanup}
          </dd>
        </div>
        <div>
          <dt>资源上限</dt>
          <dd>
            {policy.limits.cpus} CPU · {policy.limits.memoryBytes / 1024 / 1024} MiB 内存 ·{' '}
            {policy.limits.pids} 进程 · 最长 {policy.limits.maxWallClockMs / 1000}s
          </dd>
        </div>
        <div>
          <dt>发布</dt>
          <dd>
            {policy.filesystem.outputs} → {policy.tempFiles.publish} · 成功/失败/超时均清理临时文件
          </dd>
        </div>
      </dl>
    </div>
  )
}

function RuleCards() {
  return (
    <div className={styles.twoColumns}>
      <div className={styles.infoCard}>
        <h3>清理与发布矩阵</h3>
        <ul className={styles.diagnosticList}>
          {CLEANUP_RULES.map((entry) => (
            <li key={entry.case}>
              <strong>{entry.case}</strong>
              <span>{entry.action}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.infoCard}>
        <h3>拒绝轴与校验</h3>
        <ul className={styles.diagnosticList}>
          {REJECT_RULES.map((entry) => (
            <li key={entry.axis}>
              <strong>{entry.axis}</strong>
              <span>{entry.rule}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function SandboxPolicySection() {
  return (
    <section tabIndex={-1} id="sandbox" className={sharedStyles.panel} data-testid="render-sandbox-section">
      <div className={sharedStyles.panelHeader}>
        <div>
          <h2>无网无凭据 Linux 沙箱策略与清理边界</h2>
          <p className={sharedStyles.hint}>
            一次 Linux
            渲染沙箱：只读根文件系统、输入只读挂载、输出原子发布、进程组超时终止并清理；复用平台授权与通用媒体处理，不重造中台队列。
          </p>
        </div>
      </div>
      <PolicySummary />
      <RuleCards />
      <p className={sharedStyles.hint}>
        本页只展示策略，不直接启动 Chromium / FFmpeg。无网 Linux
        沙箱执行、字体/帧数/音轨/版本校验、超时与临时文件清理及原片不变由 API/CLI 行为测试与离线容器实测验证。
      </p>
    </section>
  )
}
