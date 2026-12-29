'use client'

import { useState } from 'react'
import { poses, bodies, controls, limit, readSpec, type Spec } from './ue-controls.ts'
import { angles } from './ue-poses.ts'
import type { DirectorObject, DirectorAsset, Vec3 } from './model.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import values from './ObjectEditor.module.css'
import { itemKey } from './object-actions.ts'
import inspector from './StageInspector.module.css'
import styles from './DirectorLab.module.css'

const fields = { position: '位置', rotation: '旋转 °', scale: '缩放' }
function VectorInput({
  field,
  value,
  mode,
  comparison,
  change,
}: {
  field: keyof DirectorObject['transform']
  value: Vec3
  mode: string
  comparison: { label: string; value: Vec3; sampled: boolean } | undefined
  change: (next: Vec3) => void
}) {
  return (
    <div className={values.vector}>
      <span className={inspector.vecTitle}>{fields[field]}</span>
      {['x', 'y', 'z'].map((axis, i) => (
        <label className={inspector.numberField} key={axis}>
          {axis.toUpperCase()}
          <input
            type="number"
            step={field === 'rotation' ? 5 : 0.1}
            min={field === 'scale' ? 0.01 : undefined}
            aria-label={mode + fields[field] + axis.toUpperCase()}
            value={value[i]}
            data-testid={(comparison?.sampled ? 'director-base-' : 'director-') + field + '-' + axis}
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
      {comparison && (
        <div className={values.reference} role="group" aria-label={fields[field] + comparison.label}>
          <span>{comparison.label}</span>
          {comparison.value.map((n, i) => (
            <input
              key={i}
              readOnly
              tabIndex={-1}
              value={n}
              title={String(n)}
              data-testid={(comparison.sampled ? 'director-' : 'director-base-') + field + '-' + 'xyz'[i]}
              aria-label={comparison.label + fields[field] + 'XYZ'[i]}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function ObjectEditor({ controller }: { controller: DirectorLabController }) {
  const { project, actions } = controller
  const { selection, selectObject: setSelected } = actions
  const object = project.objects.find((o) => 'object:' + o.id === selection[0])
  return (
    <div
      className={inspector.cameraFields + ' ' + values.editor}
      inert={controller.loading || controller.capturing}
    >
      <div className={inspector.numberRow}>
        <label className={inspector.numberField}>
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
  const { id } = object
  const spec = actorSpec(asset)
  return (
    <fieldset className={inspector.cameraFields + ' ' + values.controls} disabled={object.locked}>
      <div className={inspector.numberRow}>
        {spec && <PoseFields actions={actions} id={id} spec={spec} />}{' '}
        <label className={inspector.numberField}>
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
      <TransformFields controller={controller} object={object} />
    </fieldset>
  )
}
function TransformFields({
  controller,
  object,
}: {
  controller: DirectorLabController
  object: DirectorObject
}) {
  const { motion, actions } = controller
  const { auto, frame, base } = motion
  const original = base.objects.find((o) => o.id === object.id)!
  const transform = (auto ? object : original).transform
  const other = (auto ? original : object).transform
  const tracked = new Set(base.timeline?.keys.filter((k) => k.target === itemKey(object)).map((k) => k.field))
  const mode = auto ? '自动关键帧' : '基础值'
  return (
    <>
      {(auto || tracked.size > 0) && (
        <div className={values.mode}>
          <strong>{mode}</strong>
          <span>{auto ? '编辑第 ' + frame + ' 帧' : '取景按轨道采样，不改关键帧'}</span>
        </div>
      )}
      {(['position', 'rotation', 'scale'] as const).map((field) => (
        <VectorInput
          key={field}
          field={field}
          value={transform[field]}
          mode={auto ? '第 ' + frame + ' 帧' : mode}
          comparison={
            tracked.has(field)
              ? { sampled: !auto, label: auto ? '基础值' : '采样 ' + frame + ' 帧', value: other[field] }
              : undefined
          }
          change={(next) => actions.editObject(object.id, { transform: { ...transform, [field]: next } })}
        />
      ))}
    </>
  )
}

type PoseProps = { actions: DirectorLabController['actions']; id: string; spec: Spec }
function PoseFields({ actions, id, spec }: PoseProps) {
  return (
    <>
      <label className={inspector.numberField}>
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

      <label className={inspector.numberField}>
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
    <div className={inspector.jointRow}>
      <label className={inspector.numberField}>
        关节
        <select data-testid="director-joint" value={key} onChange={(event) => select(event.target.value)}>
          {controls.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className={inspector.numberField}>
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
      <label className={inspector.numberField}>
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
