'use client'

import { useState } from 'react'
import {
  AUTHORIZATION_LABELS,
  formatExpiry,
  galleryKindLabel,
  LIBRARY_LABELS,
  shortHash,
  templateStatusLabel,
  type GalleryEntryView,
  type GalleryTemplateView,
} from '../../../lib/gallery-model.ts'
import { useSelection } from '../../../lib/gallery-selection.ts'

export function TemplateCard({ template }: { template: GalleryTemplateView }) {
  return (
    <li
      className="gallery-template-card"
      data-testid="gallery-template"
      data-template-id={template.templateId}
      data-version={template.version}
      data-latest-version={template.latestVersion}
      data-status={template.status}
    >
      <div className="gallery-card-head">
        <strong className="gallery-card-title">{template.name}</strong>
        <code className="gallery-code">{template.templateId}</code>
      </div>
      <p className="gallery-version-line" data-testid="gallery-template-version">
        版本 {template.version} · 最新版本 {template.latestVersion} · {templateStatusLabel(template.status)}
      </p>
      <p className="gallery-meta" data-testid="gallery-template-style">
        风格 {template.style.name} · {LIBRARY_LABELS[template.style.library]} ·{' '}
        {galleryKindLabel(template.style.kind)} · {template.style.family}
      </p>
      <div className="gallery-media-row">
        <span className="gallery-media-chip" data-testid="gallery-template-cover">
          封面 · {template.cover.label}
        </span>
        <span className="gallery-media-chip" data-testid="gallery-template-preview">
          预览 · {template.preview?.label ?? '无预览样片'}
        </span>
      </div>
      <p className="gallery-auth-line" data-testid="gallery-template-auth">
        {AUTHORIZATION_LABELS[template.authorization.status]} · {template.authorization.scope} ·{' '}
        {template.authorization.licenseId ?? '无授权编号'} · {formatExpiry(template.authorization.expiresAt)}
      </p>
      <p className="gallery-note">
        冻结快照 <code className="gallery-code">{shortHash(template.snapshotHash)}</code> ·
        模板更新不会改变已有任务
      </p>
    </li>
  )
}

const templateIdOf = (template: GalleryTemplateView) => template.templateId
const entryIdOf = (entry: GalleryEntryView) => entry.entryId

function EntrySelect({
  label,
  testId,
  entries,
  entryId,
  disabled,
  onChange,
}: {
  label: string
  testId: string
  entries: readonly GalleryEntryView[]
  entryId: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className="gallery-field">
      <span>{label}</span>
      <select
        className="os-input"
        data-testid={testId}
        value={entryId}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {entries.length === 0 ? <option value="">暂无可选条目</option> : null}
        {entries.map((entry) => (
          <option key={entry.entryId} value={entry.entryId}>
            {entry.name}（{entry.entryId}）
          </option>
        ))}
      </select>
    </label>
  )
}

function TemplateTargetSelect({
  templates,
  templateId,
  disabled,
  onChange,
}: {
  templates: readonly GalleryTemplateView[]
  templateId: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className="gallery-field">
      <span>目标模板</span>
      <select
        className="os-input"
        data-testid="gallery-template-update-target"
        value={templateId}
        disabled={disabled || templates.length === 0}
        onChange={(event) => onChange(event.target.value)}
      >
        {templates.length === 0 ? <option value="">暂无模板</option> : null}
        {templates.map((template) => (
          <option key={template.templateId} value={template.templateId}>
            {template.name} · 最新版本 {template.latestVersion} · {templateStatusLabel(template.status)}
          </option>
        ))}
      </select>
    </label>
  )
}

function TemplateCreateForm({
  entries,
  canWrite,
  busyKey,
  onCreate,
}: {
  entries: readonly GalleryEntryView[]
  canWrite: boolean
  busyKey: string | undefined
  onCreate: (name: string, entryId: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [entryId, setEntryId] = useSelection(entries, entryIdOf)
  const disabled = !canWrite || busyKey !== undefined
  const canCreate = !disabled && name.trim().length > 0 && entryId.length > 0
  return (
    <div className="gallery-form-block">
      <h4>新建授权风格模板</h4>
      <div className="gallery-form-grid">
        <label className="gallery-field">
          <span>模板名称</span>
          <input
            className="os-input"
            data-testid="gallery-template-name"
            value={name}
            disabled={disabled}
            placeholder="例如：春日图鉴模板"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <EntrySelect
          label="来源图鉴条目"
          testId="gallery-template-entry"
          entries={entries}
          entryId={entryId}
          disabled={disabled}
          onChange={setEntryId}
        />
      </div>
      <button
        type="button"
        className="os-button os-button--primary os-button--small"
        data-testid="gallery-template-create"
        disabled={!canCreate}
        onClick={() => void onCreate(name.trim(), entryId)}
      >
        {busyKey === 'template-create' ? '正在创建模板…' : '新建模板'}
      </button>
    </div>
  )
}

function TemplateActionButtons({
  selected,
  entryId,
  busyKey,
  locked,
  onUpdate,
  onRetire,
}: {
  selected: GalleryTemplateView | undefined
  entryId: string
  busyKey: string | undefined
  locked: boolean
  onUpdate: (templateId: string, expectedVersion: number, entryId: string) => Promise<void>
  onRetire: (templateId: string, expectedVersion: number) => Promise<void>
}) {
  const actionsDisabled = locked || !selected || entryId.length === 0
  const retireDisabled = actionsDisabled || selected?.status === 'retired'
  return (
    <div className="gallery-form-actions">
      <button
        type="button"
        className="os-button os-button--secondary os-button--small"
        data-testid="gallery-template-update"
        disabled={actionsDisabled}
        onClick={() => {
          if (selected) void onUpdate(selected.templateId, selected.latestVersion, entryId)
        }}
      >
        {busyKey === 'template-update' ? '正在更新模板…' : '更新模板版本'}
      </button>
      <button
        type="button"
        className="os-button os-button--ghost os-button--small"
        data-testid="gallery-template-retire"
        disabled={retireDisabled}
        onClick={() => {
          if (selected) void onRetire(selected.templateId, selected.latestVersion)
        }}
      >
        {busyKey === 'template-retire' ? '正在停用模板…' : '停用模板'}
      </button>
    </div>
  )
}

function TemplateManageForm({
  entries,
  templates,
  canWrite,
  busyKey,
  onUpdate,
  onRetire,
}: {
  entries: readonly GalleryEntryView[]
  templates: readonly GalleryTemplateView[]
  canWrite: boolean
  busyKey: string | undefined
  onUpdate: (templateId: string, expectedVersion: number, entryId: string) => Promise<void>
  onRetire: (templateId: string, expectedVersion: number) => Promise<void>
}) {
  const [templateId, setTemplateId] = useSelection(templates, templateIdOf)
  const [entryId, setEntryId] = useSelection(entries, entryIdOf)
  const selected = templates.find((template) => template.templateId === templateId)
  const locked = !canWrite || busyKey !== undefined
  return (
    <div className="gallery-form-block">
      <h4>更新或停用模板</h4>
      <div className="gallery-form-grid">
        <TemplateTargetSelect
          templates={templates}
          templateId={templateId}
          disabled={locked}
          onChange={setTemplateId}
        />
        <EntrySelect
          label="更新来源条目"
          testId="gallery-template-update-entry"
          entries={entries}
          entryId={entryId}
          disabled={locked || entries.length === 0}
          onChange={setEntryId}
        />
      </div>
      <TemplateActionButtons
        selected={selected}
        entryId={entryId}
        busyKey={busyKey}
        locked={locked}
        onUpdate={onUpdate}
        onRetire={onRetire}
      />
    </div>
  )
}

export function GalleryTemplates({
  entries,
  templates,
  canWrite,
  busyKey,
  onCreate,
  onUpdate,
  onRetire,
}: {
  entries: readonly GalleryEntryView[]
  templates: readonly GalleryTemplateView[]
  canWrite: boolean
  busyKey: string | undefined
  onCreate: (name: string, entryId: string) => Promise<void>
  onUpdate: (templateId: string, expectedVersion: number, entryId: string) => Promise<void>
  onRetire: (templateId: string, expectedVersion: number) => Promise<void>
}) {
  return (
    <section className="gallery-section" data-testid="gallery-templates-section">
      <div className="gallery-section-head">
        <div>
          <h3>授权风格模板</h3>
          <p className="gallery-hint">模板带封面、预览、版本与授权信息；更新只产生新版本，历史任务不变。</p>
        </div>
        <span className="count-badge" data-testid="gallery-template-count">
          {templates.length} 个模板
        </span>
      </div>
      <TemplateCreateForm entries={entries} canWrite={canWrite} busyKey={busyKey} onCreate={onCreate} />
      <TemplateManageForm
        entries={entries}
        templates={templates}
        canWrite={canWrite}
        busyKey={busyKey}
        onUpdate={onUpdate}
        onRetire={onRetire}
      />
      {templates.length === 0 ? (
        <p className="gallery-empty" data-testid="gallery-templates-empty">
          还没有授权风格模板，请从已授权条目新建模板。
        </p>
      ) : (
        <ul className="gallery-card-list" data-testid="gallery-template-list">
          {templates.map((template) => (
            <TemplateCard key={template.templateId} template={template} />
          ))}
        </ul>
      )}
    </section>
  )
}
