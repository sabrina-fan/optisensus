'use client'

import { ActionButton } from '@optisensus/ui'
import { needsOriginalOrder } from '../../../../../../lib/video-generation-tasks.ts'
import { ModelAccess, SelectedModelInfo } from './VideoModelFields.tsx'
import { CreativeInputs, GenerationSettings } from './VideoModelForm.tsx'
import { MissingModelNotice, ModelSelector, NoModelsPanel, ReadonlyNote } from './VideoModelHeader.tsx'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import shared from './video.module.css'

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
      <span className={shared.metaText}>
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
  const blocked = state.tasks.some(needsOriginalOrder)
  return (
    <ActionButton
      className={shared.primaryButton}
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
    <div className={shared.panel}>
      <ReadonlyNote />
      {policy && (
        <div>
          {policy.profile.displayName} <ModelAccess policy={policy} />
        </div>
      )}
    </div>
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
    <section className={shared.panel} data-testid="video-model-panel" aria-label="生成参数">
      {controls}
    </section>
  )
}
