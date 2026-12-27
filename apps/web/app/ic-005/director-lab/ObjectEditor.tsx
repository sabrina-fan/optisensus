'use client'

import { useState } from 'react'
import { poses, bodies, mannequinSpec } from './mannequin.ts'
import type { DirectorObject, Vec3 } from './model.ts'
import type { DirectorLabController } from './use-director-lab.ts'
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
  const [selected, setSelected] = useState('')
  const object = project.objects.find((o) => o.id === selected) ?? project.objects[0]
  if (!object) return null
  const asset = project.assets.find((a) => a.id === object.assetId)
  if (!asset) return null
  const { transform, id } = object
  const spec = mannequinSpec(asset.sourceRef)
  return (
    <div className={styles.cameraFields} inert={controller.loading || controller.capturing}>
      <div className={styles.numberRow}>
        <label className={styles.numberField}>
          编辑对象
          <select data-testid="director-edit-object" value={id} onChange={(e) => setSelected(e.target.value)}>
            {project.objects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        {asset.kind === 'character' && <PoseFields actions={actions} id={id} spec={spec} />}{' '}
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
      {(['position', 'rotation', 'scale'] as const).map((field) => (
        <VectorInput
          key={field}
          field={field}
          value={transform[field]}
          change={(next) => actions.editObject(id, { transform: { ...transform, [field]: next } })}
        />
      ))}
    </div>
  )
}
function PoseFields({
  actions,
  id,
  spec,
}: {
  actions: DirectorLabController['actions']
  id: string
  spec: ReturnType<typeof mannequinSpec>
}) {
  return (
    <>
      <label className={styles.numberField}>
        人偶体型
        <select
          value={spec?.body ?? 'fixture'}
          data-testid="director-body"
          onChange={(e) => actions.editObject(id, { body: e.target.value })}
        >
          <option value="fixture">合成样例</option>
          {Object.entries(bodies).map(([value, body]) => (
            <option key={value} value={value}>
              {body.label}
            </option>
          ))}
        </select>
      </label>

      <label className={styles.numberField}>
        人偶姿势
        <select
          value={spec?.pose ?? 'fixture'}
          data-testid="director-pose"
          onChange={(e) => actions.editObject(id, { pose: e.target.value })}
        >
          <option value="fixture">合成样例</option>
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
