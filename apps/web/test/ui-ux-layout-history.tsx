import { useMemo, useRef, useState } from 'react'
import { WorkspaceLayout } from '../app/workbench/layouts/WorkspaceLayout.tsx'

export function HistoryExample() {
  const [open, setOpen] = useState(false)
  const [version, select] = useState(1)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const inspector = useMemo(
    () => ({
      label: '版本详情',
      presentation: 'inline' as const,
      narrowPlacement: 'after' as const,
      open,
      triggerRef,
      onOpenChange(next: boolean) {
        setOpen(next)
        if (!next) selected.current?.focus()
      },
      children: (
        <label>
          版本 {version} 备注
          <input key={version} />
        </label>
      ),
    }),
    [open, version],
  )
  return (
    <WorkspaceLayout variant="browser" label="成片版本" toolbar={<h1>历史作品</h1>} inspector={inspector}>
      {[1, 2].map((id) => (
        <button
          key={id}
          aria-pressed={version === id}
          onClick={(event) => {
            selected.current = event.currentTarget
            select(id)
            if (!triggerRef.current?.getClientRects().length) return
            setOpen(true)
            triggerRef.current.focus()
          }}
        >
          山谷来信 · 版本 {id}
        </button>
      ))}
    </WorkspaceLayout>
  )
}
