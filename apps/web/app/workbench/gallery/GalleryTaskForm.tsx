'use client'

import { ActionButton } from '@optisensus/ui'
import css from './styles.module.css'
import parts from '../CatalogParts.module.css'
import { useEffect, useState } from 'react'
import {
  BINDING_LABELS,
  type GalleryBindingInput,
  type GalleryBindingKind,
  type GalleryClipView,
  type GalleryEntryView,
  type GalleryTaskPayload,
  type GalleryTemplateView,
} from '../../../lib/gallery-model.ts'
import { useSelection } from '../../../lib/gallery-selection.ts'

type ItemDraft = { kind: GalleryBindingKind; sourceId: string; label: string }
type Choice = { value: string; label: string }

const DEFAULT_ITEMS: readonly ItemDraft[] = [
  { kind: 'gallery-reference', sourceId: '', label: '图鉴参考片' },
  { kind: 'history-footage', sourceId: '', label: '历史成片' },
]

function sourceChoices(
  kind: GalleryBindingKind,
  entries: readonly GalleryEntryView[],
  clips: readonly GalleryClipView[],
): Choice[] {
  if (kind === 'gallery-reference' || kind === 'gallery-style') {
    return entries.map((entry) => ({ value: entry.entryId, label: `${entry.name}（${entry.entryId}）` }))
  }
  if (kind === 'history-footage') {
    return clips.map((clip) => ({
      value: clip.clipId,
      label: `${clip.title} · v${clip.version}${clip.status === 'deleted' ? ' · 已删除' : ''}`,
    }))
  }
  return []
}

function defaultSourceId(
  kind: GalleryBindingKind,
  entries: readonly GalleryEntryView[],
  clips: readonly GalleryClipView[],
): string {
  if (kind === 'history-footage')
    return clips.find((clip) => clip.status === 'ready' && clip.referenceAllowed)?.clipId ?? ''
  if (kind === 'gallery-reference') return entries.find((entry) => entry.referenceAllowed)?.entryId ?? ''
  if (kind === 'gallery-style') return entries.find((entry) => entry.styleBindable)?.entryId ?? ''
  return ''
}

function reconcileItems(
  items: ItemDraft[],
  entries: readonly GalleryEntryView[],
  clips: readonly GalleryClipView[],
): ItemDraft[] {
  return items.map((item) => {
    if (!item.sourceId || item.kind === 'none') return item
    const available =
      item.kind === 'history-footage'
        ? clips.some(
            (clip) => clip.clipId === item.sourceId && clip.status === 'ready' && clip.referenceAllowed,
          )
        : entries.some((entry) => entry.entryId === item.sourceId)
    return available ? item : { ...item, sourceId: '' }
  })
}

function initialItems(entries: readonly GalleryEntryView[], clips: readonly GalleryClipView[]): ItemDraft[] {
  return DEFAULT_ITEMS.map((item) => ({
    ...item,
    sourceId: defaultSourceId(item.kind, entries, clips),
  }))
}

function bindingOf(item: ItemDraft): GalleryBindingInput {
  if (item.kind === 'none') return { kind: 'none' }
  if (item.kind === 'history-footage') return { kind: 'history-footage', clipId: item.sourceId }
  return { kind: item.kind, entryId: item.sourceId }
}

function payloadOf(
  title: string,
  template: GalleryTemplateView,
  items: readonly ItemDraft[],
): GalleryTaskPayload {
  return {
    title: title.trim(),
    templateId: template.templateId,
    templateVersion: template.latestVersion,
    items: items.map((item, index) => ({
      itemKey: `item-${index + 1}`,
      label: item.label.trim() || `条目 ${index + 1}`,
      binding: bindingOf(item),
    })),
  }
}

function canSubmit(
  title: string,
  template: GalleryTemplateView | undefined,
  items: readonly ItemDraft[],
  canWrite: boolean,
  busyKey: string | undefined,
): boolean {
  if (!canWrite || busyKey !== undefined || title.trim().length === 0 || !template) return false
  return items.every((item) => item.kind === 'none' || item.sourceId.length > 0)
}

const templateIdOf = (template: GalleryTemplateView) => template.templateId

function TaskItemLabelField({
  index,
  label,
  disabled,
  onChange,
}: {
  index: number
  label: string
  disabled: boolean
  onChange: (label: string) => void
}) {
  return (
    <label className={parts.field}>
      <span>条目 {index + 1} 标签</span>
      <input
        className="os-input"
        data-testid={`gallery-task-item-label-${index}`}
        value={label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function TaskItemKindSelect({
  index,
  kind,
  disabled,
  onChange,
}: {
  index: number
  kind: GalleryBindingKind
  disabled: boolean
  onChange: (kind: GalleryBindingKind) => void
}) {
  return (
    <label className={parts.field}>
      <span>条目 {index + 1} 绑定方式</span>
      <select
        className="os-input"
        data-testid={`gallery-task-item-kind-${index}`}
        value={kind}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as GalleryBindingKind)}
      >
        {Object.entries(BINDING_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

function TaskItemSourceSelect({
  index,
  kind,
  sourceId,
  choices,
  disabled,
  onChange,
}: {
  index: number
  kind: GalleryBindingKind
  sourceId: string
  choices: readonly Choice[]
  disabled: boolean
  onChange: (sourceId: string) => void
}) {
  return (
    <label className={parts.field}>
      <span>条目 {index + 1} 绑定来源</span>
      <select
        className="os-input"
        data-testid={`gallery-task-item-source-${index}`}
        value={sourceId}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{kind === 'none' ? '不绑定来源' : '请选择来源'}</option>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function TaskItemRow({
  index,
  item,
  entries,
  clips,
  disabled,
  onChange,
}: {
  index: number
  item: ItemDraft
  entries: readonly GalleryEntryView[]
  clips: readonly GalleryClipView[]
  disabled: boolean
  onChange: (index: number, next: ItemDraft) => void
}) {
  const choices = sourceChoices(item.kind, entries, clips)
  const sourceDisabled = disabled || item.kind === 'none' || choices.length === 0
  const changeKind = (kind: GalleryBindingKind) =>
    onChange(index, { ...item, kind, sourceId: defaultSourceId(kind, entries, clips) })
  return (
    <div className={css.taskItemRow} data-testid={`gallery-task-item-row-${index}`}>
      <TaskItemLabelField
        index={index}
        label={item.label}
        disabled={disabled}
        onChange={(label) => onChange(index, { ...item, label })}
      />
      <TaskItemKindSelect index={index} kind={item.kind} disabled={disabled} onChange={changeKind} />
      <TaskItemSourceSelect
        index={index}
        kind={item.kind}
        sourceId={item.sourceId}
        choices={choices}
        disabled={sourceDisabled}
        onChange={(sourceId) => onChange(index, { ...item, sourceId })}
      />
    </div>
  )
}

function TaskTitleField({
  title,
  disabled,
  onChange,
}: {
  title: string
  disabled: boolean
  onChange: (title: string) => void
}) {
  return (
    <label className={parts.field}>
      <span>任务标题</span>
      <input
        className="os-input"
        data-testid="gallery-task-title"
        value={title}
        disabled={disabled}
        placeholder="例如：混批参考片任务"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function TemplateSelect({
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
  const selected = templates.find((template) => template.templateId === templateId)
  return (
    <div className={`${css.formGrid} ${css.taskTemplateGrid}`}>
      <label className={parts.field}>
        <span>任务模板</span>
        <select
          className="os-input"
          data-testid="gallery-task-template"
          value={templateId}
          disabled={disabled || templates.length === 0}
          onChange={(event) => onChange(event.target.value)}
        >
          {templates.length === 0 ? <option value="">暂无可用模板</option> : null}
          {templates.map((template) => (
            <option key={template.templateId} value={template.templateId}>
              {template.name} · 最新 v{template.latestVersion}
            </option>
          ))}
        </select>
      </label>
      <p className={css.versionPill} data-testid="gallery-task-template-version">
        模板版本 {selected ? selected.latestVersion : '—'}
      </p>
    </div>
  )
}

function TaskItemsFieldset({
  items,
  entries,
  clips,
  disabled,
  onChange,
}: {
  items: readonly ItemDraft[]
  entries: readonly GalleryEntryView[]
  clips: readonly GalleryClipView[]
  disabled: boolean
  onChange: (position: number, next: ItemDraft) => void
}) {
  return (
    <fieldset className={css.taskItems}>
      <legend>同批逐条绑定</legend>
      {items.map((item, index) => (
        <TaskItemRow
          key={index}
          index={index}
          item={item}
          entries={entries}
          clips={clips}
          disabled={disabled}
          onChange={onChange}
        />
      ))}
    </fieldset>
  )
}

function TaskSubmitButton({
  busyKey,
  disabled,
  onSubmit,
}: {
  busyKey: string | undefined
  disabled: boolean
  onSubmit: () => void
}) {
  return (
    <ActionButton
      label="创建任务并逐条回读"
      busyLabel="正在创建任务并回读…"
      busy={busyKey === 'task-create'}
      size="small"
      variant="primary"
      testId="gallery-task-create"
      disabled={disabled}
      onClick={onSubmit}
    />
  )
}

export function GalleryTaskForm({
  entries,
  clips,
  templates,
  canWrite,
  busyKey,
  onCreate,
}: {
  entries: readonly GalleryEntryView[]
  clips: readonly GalleryClipView[]
  templates: readonly GalleryTemplateView[]
  canWrite: boolean
  busyKey: string | undefined
  onCreate: (payload: GalleryTaskPayload) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [templateId, setTemplateId] = useSelection(templates, templateIdOf)
  const [items, setItems] = useState<ItemDraft[]>(() => initialItems(entries, clips))
  useEffect(() => {
    setItems((current) => reconcileItems(current, entries, clips))
  }, [entries, clips])
  const template = templates.find((entry) => entry.templateId === templateId)
  const disabled = !canWrite || busyKey !== undefined
  const submit = canSubmit(title, template, items, canWrite, busyKey)
  const changeItem = (position: number, next: ItemDraft) => {
    setItems((current) => current.map((entry, at) => (at === position ? next : entry)))
  }
  return (
    <div className={css.formBlock} data-testid="gallery-task-form">
      <h4>创建同批风格任务</h4>
      <TaskTitleField title={title} disabled={disabled} onChange={setTitle} />
      <TemplateSelect
        templates={templates}
        templateId={templateId}
        disabled={disabled}
        onChange={setTemplateId}
      />
      <TaskItemsFieldset
        items={items}
        entries={entries}
        clips={clips}
        disabled={disabled}
        onChange={changeItem}
      />
      <TaskSubmitButton
        busyKey={busyKey}
        disabled={!submit}
        onSubmit={() => {
          if (template) void onCreate(payloadOf(title, template, items))
        }}
      />
    </div>
  )
}
