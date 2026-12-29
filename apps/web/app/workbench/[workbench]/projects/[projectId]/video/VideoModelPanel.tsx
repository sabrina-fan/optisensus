'use client'

import { ActionButton } from '@optisensus/ui'
import { ProjectReferences } from './ProjectReferences.tsx'
import { CameraFields } from '../../../../../ic-004/panorama-lab/CameraFields.tsx'
import type { ModelParameterField } from '../../../../../../lib/model-settings-model.ts'
import type {
  VideoAsset,
  VideoFormDraft,
  VideoModelPolicy,
} from '../../../../../../lib/video-generation-types.ts'
import { ModelAccess, ParameterField, ReferenceRows, SelectedModelInfo } from './VideoModelFields.tsx'
import {
  ReferenceTitle,
  MissingModelNotice,
  ModelSelector,
  NoModelsPanel,
  ReadonlyNote,
} from './VideoModelHeader.tsx'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import styles from './video.module.css'

function ratioLabel(ratio: string) {
  if (ratio === 'adaptive') return '自适应'
  if (ratio === '16:9') return '横屏 16:9'
  if (ratio === '9:16') return '竖屏 9:16'
  return ratio
}

function ParameterFields({
  policy,
  draft,
  disabled,
  onParameterChange,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
  onParameterChange: (name: string, value: string | boolean) => void
}) {
  const entries: [string, ModelParameterField][] = Object.entries(policy.profile.parameters).filter(
    ([name]) =>
      name !== 'prompt' && name !== 'aspectRatio' && !(policy.resolutions?.length && name === 'resolution'),
  )
  return (
    <>
      {entries.map(([name, field]) => (
        <ParameterField
          key={name}
          name={name}
          field={field}
          value={draft.parameterValues[name]}
          disabled={disabled}
          onChange={(value) => onParameterChange(name, value)}
        />
      ))}
    </>
  )
}

function AspectRatioField({
  ratios,
  value,
  disabled,
  onChange,
}: {
  ratios: readonly string[]
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  if (ratios.length === 0) {
    return (
      <p className={styles.metaText} data-testid="video-aspect-ratio-none">
        当前模型未声明画面比例选项，将按模型默认比例生成。
      </p>
    )
  }
  return (
    <label className={styles.field} data-testid="video-field-aspectRatio">
      <span className={styles.fieldLabel}>画面比例</span>
      <select
        className={styles.select}
        data-testid="video-aspect-ratio"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {ratios.map((ratio) => (
          <option key={ratio} value={ratio}>
            {ratioLabel(ratio)}
          </option>
        ))}
      </select>
    </label>
  )
}

function CountField({
  maxCount,
  count,
  disabled,
  onChange,
}: {
  maxCount: number
  count: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className={styles.field} data-testid="video-field-count">
      <span className={styles.fieldLabel}>
        生成数量<small>最多 {maxCount} 个</small>
      </span>
      <input
        className={styles.input}
        data-testid="video-count"
        type="number"
        min={1}
        max={maxCount}
        step={1}
        value={Number.isFinite(count) ? count : ''}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  )
}

function OutputOptions({
  policy,
  draft,
  disabled,
  onAspectRatioChange,
  onCountChange,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
  onAspectRatioChange: (value: string) => void
  onCountChange: (value: number) => void
}) {
  return (
    <div className={styles.twoColumns}>
      <AspectRatioField
        ratios={policy.aspectRatios}
        value={draft.aspectRatio}
        disabled={disabled}
        onChange={onAspectRatioChange}
      />
      <CountField
        maxCount={policy.maxCount}
        count={draft.count}
        disabled={disabled}
        onChange={onCountChange}
      />
    </div>
  )
}

function FormGrid({
  policy,
  draft,
  disabled,
  callbacks,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
  callbacks: VideoWorkspaceController
}) {
  return (
    <div className={styles.formGrid}>
      <ParameterFields
        policy={policy}
        draft={draft}
        disabled={disabled}
        onParameterChange={callbacks.setParameter}
      />
      {policy.resolutions && policy.resolutions.length > 0 && (
        <label className={styles.field}>
          <span className={styles.fieldLabel}>分辨率 *</span>
          <select
            className={styles.select}
            data-testid="video-resolution"
            value={String(draft.parameterValues.resolution ?? '')}
            disabled={disabled}
            onChange={(e) => callbacks.setParameter('resolution', e.target.value)}
          >
            <option value="">请选择分辨率</option>
            {policy.resolutions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      )}
      <OutputOptions
        policy={policy}
        draft={draft}
        disabled={disabled}
        onAspectRatioChange={callbacks.setAspectRatio}
        onCountChange={callbacks.setCount}
      />
    </div>
  )
}

function ReferenceSection({
  policy,
  draft,
  assets,
  disabled,
  callbacks,
}: {
  policy: VideoModelPolicy
  draft: VideoFormDraft
  assets: readonly VideoAsset[]
  disabled: boolean
  callbacks: VideoWorkspaceController
}) {
  if (!policy.roles.length)
    return (
      <p className={styles.metaText} data-testid="video-reference-unsupported">
        此模型不支持参考素材。
      </p>
    )
  const canAdd = draft.references.length < policy.maxReferences
  return (
    <div className={styles.sectionBlock} data-testid="video-reference-section">
      <div className={styles.subHead}>
        <ReferenceTitle policy={policy} draft={draft} />
        <button
          type="button"
          className={styles.ghostButton}
          data-testid="video-reference-add"
          disabled={disabled || !canAdd}
          onClick={() => callbacks.addReference()}
        >
          添加参考输入
        </button>
      </div>
      <ProjectReferences
        assets={assets}
        policy={policy}
        references={draft.references}
        disabled={disabled || !canAdd}
        onAdd={callbacks.addReference}
      />
      <ReferenceRows
        policy={policy}
        draft={draft}
        assets={assets}
        disabled={disabled}
        onRoleChange={callbacks.setReferenceRole}
        onAssetChange={callbacks.setReferenceAsset}
        onRemove={callbacks.removeReference}
      />
    </div>
  )
}

function FormErrors({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null
  if (errors.length === 1 && errors[0] === '已取消本次提交，未发起生成') {
    return (
      <p role="status" className={styles.metaText}>
        {errors[0]}
      </p>
    )
  }
  return (
    <ul role="alert" className={styles.errorList} data-testid="video-form-errors">
      {errors.map((message, index) => (
        <li key={`${index}-${message}`} data-testid="video-form-error">
          {message}
        </li>
      ))}
    </ul>
  )
}

export function videoPanelSlots(state: VideoWorkspaceController, canWrite: boolean) {
  const { selectedPolicy, loading, loadError, draft } = state
  if (loading || loadError || !state.policies.length) return {}
  const inspection = canWrite
    ? {}
    : {
        inspector: { label: '查看模型与参数', children: <VideoModelPanel state={state} canWrite={false} /> },
      }
  if (!selectedPolicy || !draft) return inspection
  const available = selectedPolicy.profile.available
  return {
    ...inspection,
    cost: canWrite && (
      <span className={styles.metaText}>
        {selectedPolicy.profile.provider === 'jimeng'
          ? '本机即梦 · 单机通道，非高可用。供应商不支持撤销，提交后不可取消。'
          : available
            ? '确认费用后才提交，取消也可能产生费用。'
            : '此模型暂不可用，请切换模型。'}
      </span>
    ),
    actions: <SubmitVideo state={state} canWrite={canWrite} available={available} />,
  }
}

function SubmitVideo({
  state,
  canWrite,
  available,
}: {
  state: VideoWorkspaceController
  canWrite: boolean
  available: boolean
}) {
  const { busyKey, wire } = state
  const blocked = state.tasks.some(
    (t) => t.invocation?.provider === 'jimeng' && ['unknown', 'interrupted'].includes(t.invocation.status),
  )
  return (
    <ActionButton
      className={styles.primaryButton}
      label="核价并生成视频"
      busyLabel="处理中…"
      busy={busyKey !== null}
      testId="video-submit"
      disabled={!canWrite || busyKey !== null || !wire.ready || !available || blocked}
      onClickCapture={(event) => event.currentTarget.focus({ preventScroll: true })}
      onClick={() => void state.submit()}
    />
  )
}

export function ReadonlyModel({ state }: { state: VideoWorkspaceController }) {
  const policy = state.selectedPolicy
  return (
    <div className={styles.panel}>
      <ReadonlyNote />
      {policy && (
        <div>
          {policy.profile.displayName} <ModelAccess policy={policy} />
        </div>
      )}
    </div>
  )
}

type ModelFields = {
  state: VideoWorkspaceController
  policy: VideoModelPolicy
  draft: VideoFormDraft
  disabled: boolean
}
function CreativeInputs({ state, policy, draft, disabled }: ModelFields) {
  const prompt = policy.profile.parameters.prompt
  return (
    <>
      {prompt && (
        <ParameterField
          name="prompt"
          field={prompt}
          value={draft.parameterValues.prompt}
          disabled={disabled}
          onChange={(value) => state.setParameter('prompt', value)}
        />
      )}
      <ReferenceSection
        policy={policy}
        draft={draft}
        assets={state.assets}
        disabled={disabled}
        callbacks={state}
      />
    </>
  )
}

function GenerationSettings({ state, policy, draft, disabled }: ModelFields) {
  const { wire } = state
  return (
    <>
      <FormGrid policy={policy} draft={draft} disabled={disabled} callbacks={state} />
      {policy.profile.parameters.prompt?.type === 'string' && (
        <CameraFields value={draft.camera} disabled={disabled} onChange={state.setCamera} />
      )}
      {wire.error && <p role="alert">{wire.error}</p>}
      {wire.preview && (
        <div>
          下发文本<p className={styles.wirePrompt}>{wire.preview}</p>
        </div>
      )}
      <FormErrors errors={state.formErrors} />
    </>
  )
}

export function VideoModelPanel({ state, canWrite }: { state: VideoWorkspaceController; canWrite: boolean }) {
  const { policies, selectedPolicy: policy, draft } = state
  if (!policies.length) return <NoModelsPanel />
  const disabled = !canWrite || state.busyKey !== null
  const ready = policy && draft
  const controls = (
    <>
      {ready && <CreativeInputs state={state} policy={policy} draft={draft} disabled={disabled} />}
      <ModelSelector
        policies={policies}
        draft={draft}
        disabled={disabled}
        onSelectModel={state.selectModel}
      />
      {policy ? <SelectedModelInfo policy={policy} showAccess={canWrite} /> : <MissingModelNotice />}
      {ready && <GenerationSettings state={state} policy={policy} draft={draft} disabled={disabled} />}
    </>
  )
  return (
    <section className={styles.panel} data-testid="video-model-panel" aria-label="生成参数">
      {controls}
    </section>
  )
}
