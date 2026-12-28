'use client'

import { useState } from 'react'
import { poses, bodies, controls, limit, readSpec, type Spec } from './ue-controls.ts'
import { angles } from './ue-poses.ts'
import type { DirectorObject, DirectorAsset, Vec3 } from './model.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import css from './Objects.module.css'
import styles from './DirectorLab.module.css'

const fields = { position: '位置', rotation: '旋转 °', scale: '缩放' }
function VectorInput({
  field,
  value,
  change,
}: {
  field: keyof DirectorObject['transform']
  value: Vec3
  change: (next: Vec3) => void
}) {
  return (
    <div className={styles.vecRow}>
      <span className={styles.vecTitle}>{fields[field]}</span>
      {['x', 'y', 'z'].map((axis, i) => (
        <label className={styles.numberField} key={axis}>
          {axis.toUpperCase()}
          <input
            type="number"
            step={field === 'rotation' ? 5 : 0.1}
            min={field === 'scale' ? 0.01 : undefined}
            value={value[i]}
            data-testid={'director-' + field + '-' + axis}
            onChange={(event) => {
              const n = event.currentTarget.valueAsNumber
              if (!Number.isFinite(n) || (field === 'scale' && n <= 0)) return
              const next: Vec3 = [...value]
              next[i] = n
              change(next)
            }}
          />
        </label>
      ))}
    </div>
  )
}

export function ObjectEditor({ controller }: { controller: DirectorLabController }) {
  const { project, actions } = controller
  const { selection, selectObject: setSelected } = actions
  const object = project.objects.find((o) => 'object:' + o.id === selection[0])
  return (
    <div className={styles.cameraFields} inert={controller.loading || controller.capturing}>
      <div className={styles.numberRow}>
        <label className={styles.numberField}>
          编辑对象
          <select
            data-testid="director-edit-object"
            value={object?.id ?? ''}
            onChange={(e) => setSelected(e.target.value)}
          >
            {!object && (
              <option value="" disabled>
                选择人物或模型
              </option>
            )}
            {project.objects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {object && <Properties controller={controller} object={object} />}
    </div>
  )
}
function Properties({ controller, object }: { controller: DirectorLabController; object: DirectorObject }) {
  const { project, actions } = controller
  const asset = project.assets.find((a) => a.id === object.assetId)
  if (!asset) return null
  const { transform, id } = object
  const spec = actorSpec(asset)
  return (
    <fieldset className={styles.cameraFields + ' ' + css.properties} disabled={object.locked}>
      <div className={styles.numberRow}>
        {spec && <PoseFields actions={actions} id={id} spec={spec} />}{' '}
        <label className={styles.numberField}>
          对象颜色
          <input
            data-testid="director-object-color"
            type="color"
            value={object.color ?? asset.color ?? '#ffffff'}
            onChange={(e) => actions.editObject(id, { color: e.target.value })}
          />
        </label>
        {asset.source === 'local' && (
          <button
            className={styles.secondaryButton}
            type="button"
            disabled={!object.color}
            onClick={() => actions.editObject(id, { color: null })}
          >
            恢复模型原色
          </button>
        )}
      </div>
      {spec && <JointEditor id={id} actions={actions} spec={spec} />}
      {(['position', 'rotation', 'scale'] as const).map((field) => (
        <VectorInput
          key={field}
          field={field}
          value={transform[field]}
          change={(next) => actions.editObject(id, { transform: { ...transform, [field]: next } })}
        />
      ))}
    </fieldset>
  )
}
type PoseProps = { actions: DirectorLabController['actions']; id: string; spec: Spec }
function PoseFields({ actions, id, spec }: PoseProps) {
  return (
    <>
      <label className={styles.numberField}>
        人偶体型
        <select
          value={spec.body}
          data-testid="director-body"
          onChange={(e) => actions.editObject(id, { body: e.target.value })}
        >
          {Object.entries(bodies).map(([value, body]) => (
            <option key={value} value={value}>
              {body}
            </option>
          ))}
        </select>
      </label>

      <label className={styles.numberField}>
        人偶姿势
        <select
          value={spec.pose}
          data-testid="director-pose"
          onChange={(e) => actions.editObject(id, { pose: e.target.value })}
        >
          {Object.entries(poses).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
function actorSpec(asset: DirectorAsset) {
  if (asset.kind !== 'character' || asset.source !== 'builtin') return
  try {
    return readSpec(asset.sourceRef)
  } catch {
    return
  }
}
function JointEditor({ actions, id, spec }: PoseProps) {
  const [key, select] = useState('head.pitch')
  const max = 90
  const title = controls.find((item) => item.key === key)?.label
  const value = Math.max(-max, Math.min(max, angles(spec)[key] ?? 0))
  return (
    <div className={styles.jointRow}>
      <label className={styles.numberField}>
        关节
        <select data-testid="director-joint" value={key} onChange={(event) => select(event.target.value)}>
          {controls.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.numberField}>
        {title} · 渲染范围 ±{limit(spec.body)}°
        <input
          data-testid="director-joint-angle"
          type="range"
          min={-max}
          max={max}
          step={1}
          value={value}
          onChange={(event) =>
            actions.editObject(id, { joint: key, degrees: event.currentTarget.valueAsNumber })
          }
        />
      </label>
      <label className={styles.numberField}>
        角度 °
        <input
          type="number"
          min={-max}
          max={max}
          step={1}
          value={value}
          onChange={(event) => {
            const degrees = event.currentTarget.valueAsNumber
            if (Number.isInteger(degrees) && Math.abs(degrees) <= max)
              actions.editObject(id, { joint: key, degrees })
          }}
        />
      </label>
      <button
        type="button"
        className={styles.secondaryButton}
        onClick={() => actions.editObject(id, { pose: spec.pose })}
      >
        复位关节
      </button>
    </div>
  )
}
