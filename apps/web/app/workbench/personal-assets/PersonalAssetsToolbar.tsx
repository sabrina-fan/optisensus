'use client'

import type { ChangeEvent } from 'react'

type ToolbarProps = {
  canWrite: boolean
  loading: boolean
  busyKey: string | undefined
  selectedCount: number
  onImport: (file: File) => Promise<boolean>
  onExport: () => Promise<void>
  onDeleteSelected: () => Promise<void>
  onSyncCheck: () => Promise<void>
  onReconcile: () => Promise<void>
  onReload: () => Promise<void>
}

function ImportControl({ busy, onImport }: { busy: boolean; onImport: (file: File) => Promise<boolean> }) {
  function change(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void onImport(file)
  }
  return (
    <label className={`os-button personal-file-button${busy ? ' personal-disabled' : ''}`}>
      <span>{busy ? '导入中…' : '导入 ZIP'}</span>
      <input
        className="personal-file-input"
        type="file"
        accept=".zip,application/zip"
        data-testid="personal-import-input"
        disabled={busy}
        onChange={change}
      />
    </label>
  )
}

function WriteToolbarGroup({
  busyKey,
  selectedCount,
  onSyncCheck,
  onDeleteSelected,
  onReconcile,
}: {
  busyKey: string | undefined
  selectedCount: number
  onSyncCheck: () => Promise<void>
  onDeleteSelected: () => Promise<void>
  onReconcile: () => Promise<void>
}) {
  const busy = busyKey !== undefined
  return (
    <div className="personal-toolbar-group">
      <button
        className="os-button os-button--ghost"
        type="button"
        data-testid="personal-sync-button"
        disabled={busy}
        onClick={() => void onSyncCheck()}
      >
        {busyKey === 'sync-check' ? '核对中…' : '核对同步'}
      </button>
      <button
        className="os-button os-button--ghost"
        type="button"
        hidden={selectedCount === 0}
        data-testid="personal-delete-selected"
        disabled={busy || selectedCount === 0}
        onClick={() => void onDeleteSelected()}
      >
        {busyKey === 'delete-selected' ? '同步删除中…' : `同步删除所选（${selectedCount}）`}
      </button>
      <button
        className="os-button os-button--ghost"
        type="button"
        data-testid="personal-reconcile-button"
        disabled={busy}
        onClick={() => void onReconcile()}
      >
        {busyKey === 'reconcile' ? '核对中…' : '核对持有关系'}
      </button>
    </div>
  )
}

export function PersonalAssetsToolbar(props: ToolbarProps) {
  const busy = props.busyKey !== undefined
  return (
    <div className="personal-toolbar" data-testid="personal-toolbar">
      <div className="personal-toolbar-group">
        {props.canWrite ? (
          <ImportControl busy={props.busyKey === 'import'} onImport={props.onImport} />
        ) : null}
        <button
          className="os-button os-button--ghost"
          type="button"
          data-testid="personal-export-button"
          disabled={busy}
          onClick={() => void props.onExport()}
        >
          {props.busyKey === 'export'
            ? '导出中…'
            : props.selectedCount > 0
              ? `导出所选（${props.selectedCount}）`
              : '导出全部'}
        </button>
        <button
          className="os-button os-button--ghost"
          type="button"
          data-testid="personal-reload-button"
          disabled={busy || props.loading}
          onClick={() => void props.onReload()}
        >
          刷新
        </button>
      </div>
      {props.canWrite ? (
        <WriteToolbarGroup
          busyKey={props.busyKey}
          selectedCount={props.selectedCount}
          onSyncCheck={props.onSyncCheck}
          onDeleteSelected={props.onDeleteSelected}
          onReconcile={props.onReconcile}
        />
      ) : null}
    </div>
  )
}
