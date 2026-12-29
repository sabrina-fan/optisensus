'use client'

import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { AssetBrowserProps, AssetEntry as Entry } from './types.ts'
import styles from './Browser.module.css'

type ItemProps<T extends Entry> = { entry: T; options: AssetBrowserProps<T> }

function Selection<T extends Entry>({ entry, options, selected }: ItemProps<T> & { selected: boolean }) {
  const { slots, selection, testPrefix: prefix = 'browser' } = options
  if (!selection)
    return slots.kind ? <span data-testid={`${prefix}-asset-kind`}>{slots.kind(entry)}</span> : null
  return (
    <label>
      <input
        type="checkbox"
        data-testid={prefix + '-asset-select'}
        aria-label={['选择', entry.title, slots.qualifier?.(entry)].filter(Boolean).join(' ')}
        checked={selected}
        onChange={() => selection.toggle(entry.id)}
      />
      {slots.kind && <span data-testid={`${prefix}-asset-kind`}>{slots.kind(entry)}</span>}
    </label>
  )
}

function ItemActions<T extends Entry>({
  entry,
  options,
  disabled,
  edit,
  start,
}: ItemProps<T> & {
  disabled: boolean
  edit: RefObject<HTMLButtonElement | null>
  start: () => void
}) {
  const { slots, access, testPrefix: prefix = 'browser' } = options
  const writable = access === 'write'
  const editButton = slots.editor && (
    <button
      ref={edit}
      className="os-button os-button--ghost"
      type="button"
      data-testid={`${prefix}-asset-edit`}
      disabled={disabled}
      onClick={start}
    >
      编辑
    </button>
  )
  return (
    <div className={styles.actions}>
      {slots.actions?.(entry, disabled)}
      {writable && (slots.writeActions ? slots.writeActions(entry, disabled, editButton) : editButton)}
    </div>
  )
}

function useItemEditor() {
  const [editing, setEditing] = useState(false)
  const editor = useRef<HTMLDivElement>(null)
  const edit = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)
  useLayoutEffect(() => {
    if (editing) editor.current?.querySelector<HTMLElement>('input, textarea, select, button')?.focus()
    else if (returning.current) edit.current?.focus()
    returning.current = editing
  }, [editing])
  return { editing, setEditing, editor, edit }
}

function itemState<T extends Entry>(entry: T, options: AssetBrowserProps<T>) {
  return {
    writable: options.access === 'write',
    disabled: Boolean(options.disabled || options.pending?.(entry)),
    selected: Boolean(options.selection?.ids.includes(entry.id)),
    qualifier: options.slots.qualifier?.(entry),
    attributes: options.slots.attributes?.(entry),
  }
}

export function AssetItem<T extends Entry>({ entry, options }: ItemProps<T>) {
  const { slots, testPrefix: prefix = 'browser' } = options
  const { editing, setEditing, editor, edit } = useItemEditor()
  const { writable, disabled, selected, qualifier, attributes } = itemState(entry, options)
  return (
    <article
      className={styles.item}
      {...attributes}
      data-selected={selected}
      data-testid={`${prefix}-asset-item`}
      data-entry-id={entry.id}
    >
      <header>
        <Selection entry={entry} options={options} selected={selected} />
        <h3>
          <span data-testid={`${prefix}-asset-title`}>{entry.title}</span>
          {qualifier && <small> {qualifier}</small>}
        </h3>
        {!editing && (
          <ItemActions
            entry={entry}
            options={options}
            disabled={disabled}
            edit={edit}
            start={() => setEditing(true)}
          />
        )}
      </header>
      <div>
        {slots.preview(entry)}
        {slots.details?.(entry)}
      </div>
      {editing && writable && slots.editor ? (
        <div ref={editor}>{slots.editor(entry, () => setEditing(false), disabled)}</div>
      ) : (
        slots.inspector?.(entry, writable, disabled)
      )}
    </article>
  )
}
