'use client'
import { useEffect, useRef, useState } from 'react'
import type { DirectorLabController } from './use-director-lab.ts'
import type { PendingShot } from './staged-shots.ts'
import styles from './DirectorLab.module.css'

function Zoom({ shot, close }: { shot: PendingShot; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={styles.zoom}
      aria-label="放大暂存图"
      data-testid="pending-preview"
      ref={dialog}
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
  const [zoom, setZoom] = useState<string | null>(null)
  const [selection, setSelection] = useState<string[]>([])
  const selected = tray.shots.filter((shot) => selection.includes(shot.id))
  const focused = tray.shots.find((shot) => shot.id === zoom)

  return (
    <section aria-label="截图暂存" className={styles.tray}>
      <StageButtons tray={tray} disabled={disabled} />
      {tray.shots.length > 0 && (
        <>
          <p>已暂存 {tray.shots.length} 张 · 仅当前会话可用，关闭前请写回</p>
          <ShotList tray={tray} selection={selection} setSelection={setSelection} setZoom={setZoom} />
          <div className={styles.buttonRow}>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={disabled || !selected.length}
              onClick={() => void tray.write(selected)}
            >
              写回所选（{selected.length}）
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                tray.remove()
                setSelection([])
              }}
            >
              清空暂存
            </button>
          </div>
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
}: {
  tray: DirectorLabController['tray']
  selection: string[]
  setSelection: (ids: string[]) => void
  setZoom: (id: string) => void
}) {
  const toggle = (id: string) =>
    setSelection(selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id])
  return (
    <div className={styles.shotList}>
      {tray.shots.map((shot) => (
        <div key={shot.id} data-testid="pending-shot" data-sha256={shot.input.sha256}>
          <button type="button" aria-label={'放大 ' + shot.label} onClick={() => setZoom(shot.id)}>
            <img src={shot.input.dataUrl} alt={shot.label} />
          </button>
          <label>
            <input type="checkbox" checked={selection.includes(shot.id)} onChange={() => toggle(shot.id)} />
            {shot.label}
          </label>
          <button type="button" aria-label={'删除 ' + shot.label} onClick={() => tray.remove(shot.id)}>
            删除
          </button>
        </div>
      ))}
    </div>
  )
}
