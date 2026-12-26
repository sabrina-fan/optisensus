'use client'

import { referenceAssetKey } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceWorkspaceController } from './use-reference-workspace.ts'
import styles from './reference.module.css'

function AssetField({ state, busy }: { state: ReferenceWorkspaceController; busy: boolean }) {
  const selected = state.assets.find((asset) => referenceAssetKey(asset) === state.selectedAssetKey)
  return (
    <label className={styles.field}>
      参考片视频（冻结素材版本）
      <select
        data-testid="reference-asset-select"
        data-asset-id={selected?.assetId ?? ''}
        data-version-id={selected?.versionId ?? ''}
        value={state.selectedAssetKey}
        disabled={busy || state.assets.length === 0}
        onChange={(event) => state.selectAsset(event.target.value)}
      >
        {!selected ? <option value="">请选择可用的参考片版本</option> : null}
        {state.assets.map((asset) => (
          <option key={referenceAssetKey(asset)} value={referenceAssetKey(asset)}>
            {asset.name} · {asset.fileName}
          </option>
        ))}
      </select>
      {state.assets.length === 0 ? (
        <span className={styles.warning} data-testid="reference-no-videos">
          项目暂无视频素材，请先上传参考片视频后再分析区间。
        </span>
      ) : null}
    </label>
  )
}

function IntervalFields({ state, busy }: { state: ReferenceWorkspaceController; busy: boolean }) {
  return (
    <div className={styles.fieldGrid}>
      <label className={styles.field}>
        分析起点（秒）
        <input
          type="number"
          min={0}
          step={0.001}
          data-testid="reference-start-seconds"
          value={state.startSeconds}
          disabled={busy}
          onChange={(event) => state.setStartSeconds(event.target.value)}
        />
      </label>
      <label className={styles.field}>
        分析终点（秒）
        <input
          type="number"
          min={0}
          step={0.001}
          data-testid="reference-end-seconds"
          value={state.endSeconds}
          disabled={busy}
          onChange={(event) => state.setEndSeconds(event.target.value)}
        />
      </label>
      <div className={styles.field}>
        <span>区间分析</span>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="reference-analyze"
          disabled={busy || !state.selectedAssetKey}
          onClick={() => void state.analyze()}
        >
          {state.busy === 'analyzing' ? '分析中…' : '分析区间并提取关键帧'}
        </button>
        <button
          type="button"
          className="os-button"
          data-testid="reference-analyze-proposal"
          disabled={busy || !state.selectedAssetKey}
          onClick={() => void state.analyze('proposal')}
        >
          提取 5 帧用于提案
        </button>
      </div>
    </div>
  )
}

function profileKeyOf(state: ReferenceWorkspaceController): string {
  return state.selectedProfileKey || state.profiles[0]?.profileKey || ''
}

function ProfileHint({ state }: { state: ReferenceWorkspaceController }) {
  return (
    <>
      {state.profiles.length === 0 ? (
        <p className={styles.warning} data-testid="reference-no-profiles">
          暂无可用 style.propose 模型配置，请先在模型设置中启用并发布。
        </p>
      ) : null}
      {state.selectedAnalysis ? (
        <p className={styles.hint} data-testid="reference-analysis-ready">
          已选分析 {state.selectedAnalysis.analysisId} · {state.selectedAnalysis.frameCount} 张关键帧
        </p>
      ) : (
        <p className={styles.hint}>先分析参考片区间并提取关键帧，再生成风格提案。</p>
      )}
    </>
  )
}

function ProfileField({
  state,
  canWrite,
  busy,
}: {
  state: ReferenceWorkspaceController
  canWrite: boolean
  busy: boolean
}) {
  const profileKey = profileKeyOf(state)
  const disabled = !canWrite || busy || !state.selectedAnalysis || !profileKey
  return (
    <div className={styles.fieldGrid}>
      <label className={styles.field}>
        风格提案模型（统一模型网关）
        <select
          data-testid="reference-profile-select"
          data-profile-key={profileKey}
          value={profileKey}
          disabled={busy || state.profiles.length === 0}
          onChange={(event) => state.selectProfile(event.target.value)}
        >
          {state.profiles.map((profile) => (
            <option key={profile.profileKey} value={profile.profileKey}>
              {profile.displayName} · {profile.modelId} · v{profile.configVersion}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.field}>
        <span>结构化风格提案</span>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="reference-generate-proposal"
          disabled={disabled}
          onClick={() => void state.generateProposal()}
        >
          {state.busy === 'proposal' ? '生成中…' : '生成风格提案'}
        </button>
      </div>
      <ProfileHint state={state} />
    </div>
  )
}

export function ReferenceAnalyzePanel({
  state,
  canWrite,
}: {
  state: ReferenceWorkspaceController
  canWrite: boolean
}) {
  const busy = state.busy !== null
  return (
    <section className={styles.panel} data-testid="reference-analyze-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>参考片研究</p>
          <h2>指定区间分析与关键帧</h2>
          <p className={styles.note}>
            区间先做边界预检，实测时长后再次核对；无效区间不会探测取图，也不会替换当前来源。
          </p>
        </div>
      </div>
      <AssetField state={state} busy={busy} />
      <IntervalFields state={state} busy={busy || !canWrite} />
      <ProfileField state={state} canWrite={canWrite} busy={busy} />
    </section>
  )
}
