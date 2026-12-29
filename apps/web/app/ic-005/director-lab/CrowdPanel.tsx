'use client'
import { StyleFields, BatchControls } from './CrowdStyle.tsx'
import { defaultLook, validHeight } from './crowd-style.ts'
import { useRef, useLayoutEffect, useState } from 'react'
import { crowdPositions, layouts, type Layout, type LayoutOptions } from './crowd.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import type { DirectorProject, Vec3 } from './model.ts'
import inspector from './StageInspector.module.css'
import styles from './DirectorLab.module.css'
import css from './Crowd.module.css'

type Props = { controller: DirectorLabController }

function preview(project: DirectorProject, options: LayoutOptions, height: number) {
  if (!validHeight(height)) return { error: '身高倍率须在 0.5 至 2 之间' }
  try {
    return { points: crowdPositions(project, options) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '阵列参数无效' }
  }
}
function Diagram({ points }: { points: Vec3[] }) {
  const xs = points.map((p) => p[0])
  const zs = points.map((p) => p[2])
  const x = Math.max(...xs),
    z0 = Math.min(...zs),
    z1 = Math.max(...zs)
  const scale = Math.min(260 / Math.max(2 * x, 1), 120 / Math.max(z1 - z0, 1))
  return (
    <div className={css.diagram} data-testid="crowd-preview">
      <strong>共 {points.length} 人</strong>
      <svg role="img" aria-label="阵列俯视图" viewBox="0 0 300 150">
        {points.map(([px, , pz], i) => (
          <circle
            key={i}
            cx={150 + px * scale}
            cy={75 + (pz - (z0 + z1) / 2) * scale}
            r={points.length > 48 ? 2.5 : 4}
          >
            <title>
              第 {i + 1} 人 · X {px} · Z {pz}
            </title>
          </circle>
        ))}
      </svg>
      <small>
        X {Math.min(...xs)} 至 {x} · Z {z0} 至 {z1}
      </small>
    </div>
  )
}

type Fields = { rows: string; columns: string; count: string; spacing: string }
function LayoutFields({ layout, fields, set }: { layout: Layout; fields: Fields; set: (f: Fields) => void }) {
  const input = (key: keyof Fields, label: string) => (
    <label className={inspector.numberField}>
      {label}
      <input
        type="number"
        aria-label={'群众' + label}
        value={fields[key]}
        step={key === 'spacing' ? 0.1 : 1}
        min={key === 'spacing' ? 0.1 : 1}
        max={key === 'spacing' ? 10 : key === 'count' ? 128 : 12}
        onChange={(event) => set({ ...fields, [key]: event.target.value })}
      />
    </label>
  )
  return (
    <div className={css.fields}>
      {layout === 'grid' ? (
        <>
          {input('rows', '行数')}
          {input('columns', '列数')}
        </>
      ) : (
        input('count', '人数')
      )}
      {input('spacing', '间距')}
    </div>
  )
}

function CrowdForm({ controller, close }: Props & { close: () => void }) {
  const first = useRef<HTMLSelectElement>(null)
  useLayoutEffect(() => first.current?.focus(), [])
  const [look, setLook] = useState(defaultLook)
  const [layout, setLayout] = useState<Layout>('grid')
  const [fields, set] = useState<Fields>({ rows: '3', columns: '3', count: '9', spacing: '1.2' })
  const options = {
    layout,
    rows: Number(fields.rows),
    columns: Number(fields.columns),
    count: Number(fields.count),
    spacing: Number(fields.spacing),
  }
  const { points, error } = preview(controller.project, options, look.height)
  return (
    <section className={css.panel} data-testid="crowd-form" aria-label="群众阵列">
      <div className={css.form}>
        <label className={inspector.numberField}>
          排列方式
          <select
            ref={first}
            aria-label="排列方式"
            value={layout}
            onChange={(event) => setLayout(event.target.value as Layout)}
          >
            {Object.entries(layouts).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <LayoutFields layout={layout} fields={fields} set={set} />
        <StyleFields look={look} set={setLook} />
        <div className={styles.buttonRow}>
          <button type="button" className={styles.secondaryButton} onClick={close}>
            取消阵列
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={!points}
            onClick={() => {
              if (controller.actions.createCrowd(options, look)) close()
            }}
          >
            确认添加群众
          </button>
        </div>
      </div>
      {points ? (
        <Diagram points={points} />
      ) : (
        <p role="alert" data-testid="crowd-error">
          {error}
        </p>
      )}
    </section>
  )
}

export function CrowdPanel({ controller }: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)
  useLayoutEffect(() => {
    if (!open && returning.current) {
      returning.current = false
      trigger.current?.focus()
    }
  }, [open])
  return (
    <div className={css.container} inert={controller.loading || controller.capturing}>
      {!open && <BatchControls controller={controller} />}
      {open ? (
        <CrowdForm
          controller={controller}
          close={() => {
            returning.current = true
            setOpen(false)
          }}
        />
      ) : (
        <button ref={trigger} type="button" className={styles.secondaryButton} onClick={() => setOpen(true)}>
          添加群众阵列
        </button>
      )}
    </div>
  )
}
