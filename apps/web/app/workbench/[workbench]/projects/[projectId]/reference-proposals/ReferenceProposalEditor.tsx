'use client'

import { useState } from 'react'
import {
  contentMotionNotesText,
  contentPaletteText,
  editableCitationsText,
} from '../../../../../../lib/reference-proposal-model.ts'
import type {
  ReferenceLayoutOption,
  ReferenceProposal,
  ReferenceProposalCitation,
  ReferenceProposalContent,
} from '../../../../../../lib/reference-proposal-types.ts'
import styles from './reference.module.css'

type Draft = {
  title: string
  summary: string
  layoutKey: string
  palette: string
  typography: string
  motionNotes: string
  citations: string
}

function draftOf(content: ReferenceProposalContent): Draft {
  return {
    title: content.title,
    summary: content.summary,
    layoutKey: content.layoutKey,
    palette: contentPaletteText(content),
    typography: content.typography,
    motionNotes: contentMotionNotesText(content),
    citations: editableCitationsText(content),
  }
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

function splitLines(value: string): string[] {
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

function parseCitations(value: string): ReferenceProposalCitation[] | string {
  const citations: ReferenceProposalCitation[] = []
  for (const line of splitLines(value)) {
    const matched = line.match(/^(\d+)\s*[:：]\s*(.+)$/u)
    if (!matched) return '关键帧引用格式应为「帧序号: 说明」，每行一条。'
    const frameIndex = Number(matched[1])
    const note = matched[2]?.trim() ?? ''
    if (!Number.isInteger(frameIndex) || frameIndex < 0 || note.length === 0) {
      return '关键帧引用需要非负整数帧序号和说明。'
    }
    citations.push({ frameIndex, note })
  }
  return citations
}

function draftChanges(
  draft: Draft,
  kind: ReferenceProposal['kind'],
): Partial<ReferenceProposalContent> | string {
  const base = {
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    layoutKey: draft.layoutKey,
    palette: splitList(draft.palette),
    typography: draft.typography.trim(),
    motionNotes: splitLines(draft.motionNotes),
  }
  if (kind !== 'reference') return base
  const citations = parseCitations(draft.citations)
  if (typeof citations === 'string') return citations
  return { ...base, citations }
}

function TextField({
  label,
  testId,
  value,
  disabled,
  onChange,
}: {
  label: string
  testId: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <input
        type="text"
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function AreaField({
  label,
  testId,
  value,
  disabled,
  onChange,
}: {
  label: string
  testId: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <textarea
        rows={2}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

type FieldProps = {
  draft: Draft
  disabled: boolean
  onChange: (field: keyof Draft, value: string) => void
}

function EditorIdentityFields({
  draft,
  layouts,
  disabled,
  onChange,
}: FieldProps & { layouts: ReferenceLayoutOption[] }) {
  return (
    <>
      <TextField
        label="标题"
        testId="reference-edit-title"
        value={draft.title}
        disabled={disabled}
        onChange={(value) => onChange('title', value)}
      />
      <label className={styles.field}>
        排版方案
        <select
          data-testid="reference-edit-layout"
          value={draft.layoutKey}
          disabled={disabled}
          onChange={(event) => onChange('layoutKey', event.target.value)}
        >
          {layouts.map((layout) => (
            <option key={layout.key} value={layout.key}>
              {layout.name} · {layout.key}
            </option>
          ))}
        </select>
      </label>
      <AreaField
        label="摘要"
        testId="reference-edit-summary"
        value={draft.summary}
        disabled={disabled}
        onChange={(value) => onChange('summary', value)}
      />
      <TextField
        label="配色（逗号分隔）"
        testId="reference-edit-palette"
        value={draft.palette}
        disabled={disabled}
        onChange={(value) => onChange('palette', value)}
      />
    </>
  )
}

function EditorStyleFields({
  draft,
  proposal,
  disabled,
  onChange,
}: FieldProps & { proposal: ReferenceProposal }) {
  const citationLabel =
    proposal.kind === 'reference' ? '关键帧引用（每行「帧序号: 说明」）' : '关键帧引用（排版提案不支持引用）'
  return (
    <>
      <TextField
        label="字体说明"
        testId="reference-edit-typography"
        value={draft.typography}
        disabled={disabled}
        onChange={(value) => onChange('typography', value)}
      />
      <AreaField
        label="动效说明（每行一条）"
        testId="reference-edit-motion-notes"
        value={draft.motionNotes}
        disabled={disabled}
        onChange={(value) => onChange('motionNotes', value)}
      />
      <AreaField
        label={citationLabel}
        testId="reference-edit-citations"
        value={proposal.kind === 'reference' ? draft.citations : ''}
        disabled={disabled || proposal.kind !== 'reference'}
        onChange={(value) => onChange('citations', value)}
      />
    </>
  )
}

function EditorFields({
  draft,
  proposal,
  layouts,
  disabled,
  onChange,
}: {
  draft: Draft
  proposal: ReferenceProposal
  layouts: ReferenceLayoutOption[]
  disabled: boolean
  onChange: (field: keyof Draft, value: string) => void
}) {
  return (
    <div className={styles.editorGrid}>
      <EditorIdentityFields draft={draft} layouts={layouts} disabled={disabled} onChange={onChange} />
      <EditorStyleFields draft={draft} proposal={proposal} disabled={disabled} onChange={onChange} />
    </div>
  )
}

function EditorSaveFooter({
  busy,
  disabled,
  canWrite,
  onSubmit,
}: {
  busy: boolean
  disabled: boolean
  canWrite: boolean
  onSubmit: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="reference-edit-save"
        disabled={disabled}
        onClick={onSubmit}
      >
        {busy ? '保存中…' : '保存修订'}
      </button>
      {!canWrite ? <span className={styles.hint}>只读成员不能保存修订。</span> : null}
    </div>
  )
}

export function ReferenceProposalEditor({
  proposal,
  layouts,
  busy,
  canWrite,
  onSave,
}: {
  proposal: ReferenceProposal
  layouts: ReferenceLayoutOption[]
  busy: boolean
  canWrite: boolean
  onSave: (
    proposalId: string,
    expectedRevision: number,
    changes: Partial<ReferenceProposalContent>,
  ) => Promise<void>
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(proposal.content))
  const [localError, setLocalError] = useState<string | null>(null)
  const disabled = !canWrite || busy
  const change = (field: keyof Draft, value: string) => {
    setDraft((previous) => ({ ...previous, [field]: value }))
  }
  const submit = async () => {
    const changes = draftChanges(draft, proposal.kind)
    if (typeof changes === 'string') {
      setLocalError(changes)
      return
    }
    setLocalError(null)
    await onSave(proposal.proposalId, proposal.revision, changes)
  }
  return (
    <section className={styles.traceBox} data-testid="reference-proposal-editor">
      <div className={styles.detailHead}>
        <div>
          <h3>编辑提案内容</h3>
          <p className={styles.note}>修订会保留原始提案与每次历史版本，过期修订将被拒绝。</p>
        </div>
        <span className={styles.badge} data-testid="reference-revision">
          修订 v{proposal.revision}
        </span>
      </div>
      <EditorFields
        draft={draft}
        proposal={proposal}
        layouts={layouts}
        disabled={disabled}
        onChange={change}
      />
      {localError ? (
        <p className={styles.warning} data-testid="reference-edit-error">
          {localError}
        </p>
      ) : null}
      <EditorSaveFooter busy={busy} disabled={disabled} canWrite={canWrite} onSubmit={() => void submit()} />
    </section>
  )
}
