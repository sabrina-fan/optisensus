'use client'

import type { LabEngineAccess } from './render-lab-model.ts'
import styles from './LicenseGateSection.module.css'
import sharedStyles from './RenderLab.module.css'

type EngineCardProps = {
  access: LabEngineAccess
  detail: string
}

function runtimeLabel(access: LabEngineAccess): string {
  if (!access.runtime.implemented) return '未接入（仅契约占位）'
  return access.runtime.executable ? '可执行（CLI/API 沙箱）' : '不可执行'
}

function EngineCard({ access, detail }: EngineCardProps) {
  const blocked = access.blockedCode !== undefined
  return (
    <article
      className={`${styles.engineCard} ${blocked ? styles.engineBlocked : styles.engineAllowed}`}
      data-testid={`render-engine-${access.engine}`}
      data-license={access.license.state}
      data-runtime={String(access.runtime.executable)}
      data-executed={String(access.runtime.executed)}
      data-blocked-code={access.blockedCode ?? 'none'}
    >
      <h3>{access.label}</h3>
      <p className={sharedStyles.hint}>{detail}</p>
      <dl className={styles.kv}>
        <div>
          <dt>许可</dt>
          <dd data-testid={`render-license-${access.engine}`}>{access.license.state}</dd>
        </div>
        <div>
          <dt>依据</dt>
          <dd>{access.license.basis}</dd>
        </div>
        <div>
          <dt>证据</dt>
          <dd className={sharedStyles.monoSmall}>{access.license.evidenceRef}</dd>
        </div>
        <div>
          <dt>遥测</dt>
          <dd>{access.license.telemetry ?? '未声明'}</dd>
        </div>
        <div>
          <dt>运行时</dt>
          <dd>{runtimeLabel(access)}</dd>
        </div>
        <div>
          <dt>已执行</dt>
          <dd>否（从不执行）</dd>
        </div>
      </dl>
      {blocked ? (
        <p className={styles.blockedNote}>
          <strong>{access.blockedCode}</strong> · {access.blockedReason}
        </p>
      ) : null}
    </article>
  )
}

type LicenseGateSectionProps = {
  accesses: readonly LabEngineAccess[]
  injected: boolean
  onToggle: () => void
}

export function LicenseGateSection({ accesses, injected, onToggle }: LicenseGateSectionProps) {
  const remotion = accesses.find((entry) => entry.engine === 'remotion')
  const remotionLicense = remotion?.license.state ?? 'blocked'
  const remotionRuntime = remotion?.runtime.executable ?? false
  const remotionCode = remotion?.blockedCode ?? 'none'
  return (
    <section tabIndex={-1} id="license" className={sharedStyles.panel} data-testid="render-license-section">
      <div className={sharedStyles.panelHeader}>
        <div>
          <h2>引擎许可门禁与可注入批准配置</h2>
          <p className={sharedStyles.hint}>
            ENG-RIGHTS：Remotion 4.0.484
            自动化渲染尚未获书面放行。默认门禁阻断；注入批准仅演示配置路径，运行时仍不可用且从不执行。
          </p>
        </div>
        <button
          type="button"
          className={sharedStyles.secondaryButton}
          data-testid="render-remotion-inject"
          aria-pressed={injected}
          onClick={onToggle}
        >
          {injected ? '撤销注入批准' : '注入 Remotion 批准配置（演示）'}
        </button>
      </div>
      <div
        className={sharedStyles.result}
        data-testid="render-license-result"
        data-remotion-license={remotionLicense}
        data-remotion-runtime={String(remotionRuntime)}
        data-remotion-executed="false"
        data-remotion-blocked-code={remotionCode}
        data-remotion-injected={String(injected)}
      >
        <p>
          <strong>Remotion 门禁：</strong>
          {injected ? '已注入批准配置' : '默认批准配置'} · 许可 {remotionLicense} · 运行时可执行{' '}
          {String(remotionRuntime)} · 已执行 false · 阻断码 {remotionCode}
        </p>
      </div>
      <div className={styles.cardGrid}>
        {accesses.map((access) => (
          <EngineCard
            key={access.engine}
            access={access}
            detail={
              access.engine === 'remotion'
                ? 'ENG-RIGHTS 尚未书面放行，运行时未接入；注入批准也不执行'
                : access.engine === 'ffmpeg'
                  ? '固定缩放、帧率、帧数与 AAC 48kHz 双声道'
                  : '固定卡片模板逐帧截图 + FFmpeg 编码，不使用 Remotion'
            }
          />
        ))}
      </div>
    </section>
  )
}
