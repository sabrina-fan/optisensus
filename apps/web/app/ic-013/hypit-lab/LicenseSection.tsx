import {
  CLEAN_ROOM_IMPLEMENTATION,
  ENG_RIGHTS_NOTE,
  ENG_RIGHTS_STATE,
  LICENSE_NOTICE,
  TOOL_COMPATIBILITY,
} from './hypit-license.ts'
import styles from './HypitLab.module.css'

const DIAGNOSTICS = [
  {
    code: 'DEPENDENCY_MISSING',
    trigger: '缺少 Chromium / FFmpeg / ffprobe',
    outcome: '返回诊断，不创建输出文件或暂存残片',
  },
  {
    code: 'RENDER_TIMEOUT',
    trigger: '渲染或媒体命令超时',
    outcome: '终止进程与子进程，清理暂存目录，不覆盖旧文件',
  },
  {
    code: 'MEDIA_OUT_OF_RANGE',
    trigger: '取帧、切段或拼图超出媒体范围',
    outcome: '返回诊断，不写入帧图或成片',
  },
  {
    code: 'SVML_BUILD_FAILED',
    trigger: '同一轨道重复占用同一时间窗槽位',
    outcome: '返回 Visual Track … already contains …，不发布残片',
  },
  {
    code: 'SVML_INVALID',
    trigger: 'SVML / SVS / SVRun 标记、引用或运行时配置不合法',
    outcome: '返回具体诊断，不进入渲染阶段',
  },
] as const

export function LicenseSection() {
  return (
    <section id="license" className={styles.panel} data-testid="hypit-license">
      <div className={styles.panelHeader}>
        <div>
          <h2>内部许可、归属声明与诊断边界</h2>
          <p className={styles.hint}>
            本页为洁净室兼容实现，只读核对原版行为，不复制、不导入、不运行原版源码。
          </p>
        </div>
      </div>
      <div className={styles.twoColumns}>
        <div className={styles.infoCard}>
          <h3>ENG-RIGHTS 许可结论</h3>
          <p>{LICENSE_NOTICE}</p>
          <p>
            <strong>放行状态：</strong>
            {ENG_RIGHTS_STATE}
          </p>
          <p>{ENG_RIGHTS_NOTE}</p>
          <p className={styles.monoSmall}>
            兼容目标：{TOOL_COMPATIBILITY} · 实现：{CLEAN_ROOM_IMPLEMENTATION}
          </p>
          <p className={styles.hint}>
            待确认缺口：视觉模型分析、真实授权链接下载、随包原样例失败的处理决定、真实项目交付与最终书面放行。
          </p>
        </div>
        <div className={styles.infoCard} data-testid="hypit-diagnostics">
          <h3>引擎诊断约定（API 测试与 Linux 验证）</h3>
          <ul className={styles.diagnosticList}>
            {DIAGNOSTICS.map((entry) => (
              <li key={entry.code}>
                <strong>{entry.code}</strong>
                <span>{entry.trigger}</span>
                <span className={styles.hint}>{entry.outcome}</span>
              </li>
            ))}
          </ul>
          <p className={styles.hint}>
            浏览器页不直接启动本机 Chromium/FFmpeg；以上失败分支由 API 行为测试与干净 Linux 容器实测记录验证。
          </p>
        </div>
      </div>
    </section>
  )
}
