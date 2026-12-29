'use client'

import styles from './Draft.module.css'
import parts from '../CatalogParts.module.css'
import {
  draftStatusLabel,
  type DraftAssetOption,
  type DraftGrantKind,
  type DraftGrantView,
  type DraftSaveInput,
  type DraftView,
} from '../../../lib/draft-model.ts'
import type { DraftActions } from '../../../lib/draft-actions.ts'
import { DraftAuthBar } from './DraftAuthBar.tsx'
import { DraftHistory } from './DraftHistory.tsx'
import { DraftReferences } from './DraftReferences.tsx'
import { DraftVersionForm } from './DraftVersionForm.tsx'

function DetailHeader({ draft }: { draft: DraftView }) {
  return (
    <div className={`${styles.sectionHead} ${styles.detailHead}`}>
      <div>
        <h3 data-testid="draft-current-title">{draft.title}</h3>
        <p className={parts.meta} data-testid="draft-current-summary">
          状态：{draftStatusLabel(draft.status)} · 当前版本 {draft.currentVersion} · 已发布版本{' '}
          {draft.publishedVersion ?? '未发布'}
        </p>
      </div>
      <details>
        <summary>草稿编号</summary>
        <code className={parts.code} data-testid="draft-id">
          {draft.draftId}
        </code>
      </details>
    </div>
  )
}

export function DraftDetail({
  draft,
  assets,
  canWrite,
  busyKey,
  grant,
  actions,
}: {
  draft: DraftView
  assets: readonly DraftAssetOption[]
  canWrite: boolean
  busyKey: string | undefined
  grant: DraftGrantView | undefined
  actions: DraftActions
}) {
  const saveVersion = (input: DraftSaveInput): Promise<boolean> => actions.saveVersion(draft.draftId, input)
  const grantFor = (referenceId: string, kind: DraftGrantKind): Promise<void> =>
    actions.grant(draft.draftId, referenceId, kind)
  return (
    <section
      data-testid="draft-detail"
      data-draft-id={draft.draftId}
      data-status={draft.status}
      data-current-version={draft.currentVersion}
      data-published-version={draft.publishedVersion ?? ''}
      data-authorization-state={draft.authorization.state}
      data-publishable={String(draft.publishable)}
      data-renderable={String(draft.renderable)}
      data-references-confirmed={String(draft.referencesConfirmed)}
      data-pending-count={draft.pendingReferenceCount}
      data-reselect-count={draft.needsReselectCount}
    >
      <DetailHeader draft={draft} />
      <DraftAuthBar
        draft={draft}
        canWrite={canWrite}
        busyKey={busyKey}
        onReauthorize={() => actions.reauthorize(draft.draftId)}
        onReconcile={() => actions.reconcile(draft.draftId)}
        onPublish={() => actions.publish(draft.draftId)}
        onRender={() => actions.render(draft.draftId)}
      />
      <DraftReferences draft={draft} assets={assets} busyKey={busyKey} grant={grant} onGrant={grantFor} />
      <DraftHistory draft={draft} />
      <DraftVersionForm
        draft={draft}
        assets={assets}
        canWrite={canWrite}
        busyKey={busyKey}
        onSave={saveVersion}
      />
    </section>
  )
}
