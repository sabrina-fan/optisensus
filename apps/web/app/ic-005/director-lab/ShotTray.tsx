'use client'
import { useLayoutEffect, useRef, useState } from 'react'
import type { DirectorLabController } from './use-director-lab.ts'
import type { PendingShot } from './staged-shots.ts'
import css from './ShotTrayFocus.module.css'
import styles from './DirectorLab.module.css'

function Zoom({ shot, close }: { shot: PendingShot; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={styles.zoom + ' ' + css.preview}
      aria-label="放大暂存图"
      data-testid="pending-preview"
      ref={dialog}
      onKeyDown={(e) => {
        if (e.key === 'Tab') {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <img alt={shot.label} src={shot.input.dataUrl} />
      <button type="button" className={styles.secondaryButton} onClick={close}>
        收起大图
      </button>
    </dialog>
  )
}

function StageButtons({ tray, disabled }: { tray: DirectorLabController['tray']; disabled: boolean }) {
  return (
    <div className={styles.buttonRow}>
      {(
        [
          [1, '暂存当前机位'],
          [4, '环绕四方位'],
          [12, '环绕十二方位'],
        ] as const
      ).map(([count, label]) => (
        <button
          key={count}
          type="button"
          disabled={disabled}
          className={styles.secondaryButton}
          onClick={() => void tray.stage(count)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function ShotTray({ controller, disabled }: { controller: DirectorLabController; disabled: boolean }) {
  const tray = controller.tray
  const { section, destination, selected, selection, setSelection, focused, setZoom, remove } =
    useShotList(tray)
  return (
    <section aria-label="截图暂存" ref={section} className={styles.tray + ' ' + css.queue}>
      <StageButtons tray={tray} disabled={disabled} />
      {tray.clearedCount > 0 && (
        <div className={styles.buttonRow}>
          <span>已清空 {tray.clearedCount} 张</span>
          <button
            type="button"
            data-undo=""
            className={styles.secondaryButton}
            disabled={disabled}
            onClick={() => {
              destination.current = '[data-shot]'
              tray.undoClear()
            }}
          >
            撤销清空
          </button>
        </div>
      )}
      {tray.shots.length > 0 && (
        <>
          <p>已暂存 {tray.shots.length} 张 · 仅当前会话可用，关闭前请写回</p>
          <ShotList
            tray={tray}
            selection={selection}
            setSelection={setSelection}
            setZoom={setZoom}
            remove={remove}
            busy={controller.capturing}
          />
          <SelectionActions
            tray={tray}
            selected={selected}
            disabled={disabled}
            busy={controller.capturing}
            clear={() => {
              destination.current = '[data-undo]'
              tray.remove()
            }}
          />
        </>
      )}
      {focused && <Zoom shot={focused} close={() => setZoom(null)} />}
    </section>
  )
}

function ShotList({
  tray,
  selection,
  setSelection,
  setZoom,
  remove,
  busy,
}: {
  tray: DirectorLabController['tray']
  selection: string[]
  setSelection: (ids: string[]) => void
  setZoom: (id: string) => void
  remove: (index: number) => void
  busy: boolean
}) {
  const toggle = (id: string) =>
    setSelection(selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id])
  return (
    <div className={styles.shotList}>
      {tray.shots.map((shot, index) => (
        <div key={shot.id} data-testid="pending-shot" data-sha256={shot.input.sha256}>
          <button
            data-shot={shot.id}
            type="button"
            aria-label={'放大 ' + shot.label}
            onClick={(event) => {
              event.currentTarget.focus()
              setZoom(shot.id)
            }}
          >
            <img src={shot.input.dataUrl} alt={shot.label} />
          </button>
          <label>
            <input type="checkbox" checked={selection.includes(shot.id)} onChange={() => toggle(shot.id)} />
            {shot.label}
          </label>
          <button
            type="button"
            aria-label={'删除 ' + shot.label}
            disabled={busy}
            onClick={() => remove(index)}
          >
            删除
          </button>
        </div>
      ))}
    </div>
  )
}

function useShotList(tray: DirectorLabController['tray']) {
  const [zoom, setZoom] = useState<string | null>(null)
  const [selection, setSelection] = useState<string[]>([])
  const section = useRef<HTMLElement>(null)
  const destination = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!destination.current) return
    section.current?.querySelector<HTMLButtonElement>(destination.current)?.focus()
    destination.current = null
  })
  function remove(index: number) {
    const shot = tray.shots[index]
    if (!shot) return
    const adjacent = tray.shots[index + 1] ?? tray.shots[index - 1]
    destination.current = adjacent ? `[data-shot="${adjacent.id}"]` : 'button:enabled'
    setSelection(selection.filter((id) => id !== shot.id))
    tray.remove(shot.id)
  }
  const selected = tray.shots.filter((shot) => selection.includes(shot.id))
  const focused = tray.shots.find((shot) => shot.id === zoom)

  return { section, destination, selected, selection, setSelection, focused, setZoom, remove }
}

function SelectionActions({
  tray,
  selected,
  disabled,
  busy,
  clear,
}: {
  tray: DirectorLabController['tray']
  selected: PendingShot[]
  disabled: boolean
  busy: boolean
  clear: () => void
}) {
  return (
    <div className={styles.buttonRow}>
      <button
        type="button"
        className={styles.primaryButton}
        disabled={disabled || !selected.length}
        onClick={() => void tray.write(selected)}
      >
        写回所选（{selected.length}）
      </button>
      <button type="button" className={styles.secondaryButton} disabled={busy} onClick={clear}>
        清空暂存
      </button>
    </div>
  )
}
