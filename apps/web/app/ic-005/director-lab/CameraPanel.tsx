'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  cameraPreset,
  cameraViewPresets,
  defaultCameraView,
  orbitPoint,
  type CameraViewPreset,
} from './camera-controls.ts'
import { cameraTarget } from './camera-target.ts'
import type { DirectorCamera, Vec3 } from './model.ts'
import { ASPECT_PRESETS, ASPECT_RATIOS, type AspectRatioValue } from './model.ts'
import { selectedCameraIds, type CameraPatch } from './project.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import inspector from './StageInspector.module.css'
import styles from './DirectorLab.module.css'

const cameraViewKeys = Object.keys(cameraViewPresets) as CameraViewPreset[]
const yawPitchAxes = [0, 1]
const freeAxes: number[] = []

function NumberField(props: {
  label: string
  testId: string
  value: number
  step: number
  min?: number
  max?: number
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className={inspector.numberField}>
      <span>{props.label}</span>
      <input
        type="number"
        data-testid={props.testId}
        value={props.value}
        step={props.step}
        disabled={props.disabled}
        min={props.min}
        max={props.max}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber
          if (!Number.isFinite(next)) return
          if (props.min !== undefined && next < props.min) return
          if (props.max !== undefined && next > props.max) return
          props.onChange(next)
        }}
      />
    </label>
  )
}

function VecEditor(props: {
  title: string
  prefix: string
  values: Vec3
  step: number
  disabled?: number[]
  onChange: (axis: 0 | 1 | 2, value: number) => void
}) {
  const labels = ['X', 'Y', 'Z'] as const
  return (
    <div className={inspector.vecRow}>
      <span className={inspector.vecTitle}>{props.title}</span>
      <div className={inspector.numberRow}>
        {labels.map((label, index) => (
          <NumberField
            key={label}
            label={label}
            testId={`${props.prefix}-${label.toLowerCase()}`}
            value={props.values[index]!}
            disabled={props.disabled?.includes(index) ?? false}
            step={props.step}
            onChange={(value) => props.onChange(index as 0 | 1 | 2, value)}
          />
        ))}
      </div>
    </div>
  )
}

function patchVec(
  camera: DirectorCamera,
  field: 'position' | 'rotation',
  axis: 0 | 1 | 2,
  value: number,
): Vec3 {
  const next: Vec3 = [...camera.transform[field]]
  next[axis] = value
  return next
}

function CameraList({ controller }: { controller: DirectorLabController }) {
  const { project } = controller
  return (
    <div
      className={inspector.cameraList}
      data-testid="director-camera-list"
      data-count={project.cameras.length}
    >
      <label>
        <input
          type="checkbox"
          checked={selectedCameraIds(project).length === project.cameras.length}
          onChange={(e) => controller.actions.selectAll(e.currentTarget.checked)}
        />
        全选机位
      </label>
      {project.cameras.map((camera) => {
        const active = camera.id === project.activeCameraId
        return (
          <div className={inspector.cameraRow} key={camera.id}>
            <input
              type="checkbox"
              aria-label={'选择' + camera.name}
              checked={selectedCameraIds(project).includes(camera.id)}
              onChange={(e) => controller.actions.toggleCamera(camera.id, e.currentTarget.checked)}
            />
            <button
              type="button"
              className={active ? inspector.cameraActive : inspector.cameraItem}
              data-testid={`director-camera-${camera.id}`}
              data-active={active ? 'true' : 'false'}
              aria-pressed={active}
              onClick={() => controller.actions.selectCamera(camera.id)}
            >
              <span>{camera.name}</span>
              <span className={styles.muted}>
                {camera.id} · FOV {camera.fov}° · {camera.aspectRatio}
              </span>
            </button>
          </div>
        )
      })}
    </div>
  )
}

function useTargetRemovalNotice(props: {
  controller: DirectorLabController
  camera: DirectorCamera
  onLost: (cameraId: string, label: string) => void
  onRestore: (cameraId: string) => void
}) {
  const { controller, camera, onLost, onRestore } = props
  const { project } = controller
  const lastProject = useRef(project)
  useEffect(() => {
    const prior = lastProject.current
    const missing = prior.objects.find(
      (object) =>
        prior.cameras.some((entry) => entry.id === camera.id && entry.targetObjectId === object.id) &&
        !project.objects.some((item) => item.id === object.id),
    )
    if (missing) onLost(camera.id, missing.name + '（' + missing.id + '）')
    else if (camera.targetObjectId) onRestore(camera.id)
    lastProject.current = project
  }, [camera.id, camera.targetObjectId, onLost, onRestore, project])
}

function CameraViewButtons(props: {
  controller: DirectorLabController
  camera: DirectorCamera
  onRestore: (cameraId: string) => void
}) {
  const { controller, camera, onRestore } = props
  const focus = cameraTarget(controller.project, camera) ?? orbitPoint
  const update = (patch: CameraPatch): void => controller.actions.updateCamera(camera.id, patch)
  return (
    <div className={inspector.vecRow} role="group" aria-label="快捷机位">
      {cameraViewKeys.map((preset) => (
        <button
          type="button"
          key={preset}
          className={styles.secondaryButton}
          data-testid={'camera-preset-' + preset}
          onClick={() => update({ ...cameraPreset(preset, focus), targetObjectId: null })}
        >
          {cameraViewPresets[preset].label}
        </button>
      ))}
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="camera-reset"
        onClick={() => {
          update({ ...defaultCameraView, targetObjectId: null })
          onRestore(camera.id)
        }}
      >
        重置当前机位
      </button>
    </div>
  )
}

function CameraTargetControl(props: {
  controller: DirectorLabController
  camera: DirectorCamera
  lost: string | undefined
}) {
  const { controller, camera, lost } = props
  const deleted = camera.targetObjectId === undefined && lost !== undefined
  return (
    <>
      <label className={inspector.numberField}>
        <span>注视目标</span>
        <select
          data-testid="camera-target"
          value={camera.targetObjectId ?? ''}
          onChange={(event) =>
            controller.actions.updateCamera(camera.id, { targetObjectId: event.currentTarget.value || null })
          }
        >
          <option value="">手动坐标</option>
          {controller.project.objects.map((object) => (
            <option key={object.id} value={object.id}>
              {object.name}（{object.id}）
            </option>
          ))}
        </select>
      </label>
      {deleted && (
        <p role="status" data-testid="camera-target-state">
          注视目标 {lost} 已删除，已保留朝向并切回手动
        </p>
      )}
      {camera.targetObjectId && (
        <p data-testid="camera-target-state" role="status">
          持续注视 {camera.targetObjectId}，可调位置、滚转 Z 与 FOV
        </p>
      )}
    </>
  )
}

function CameraLensFields(props: { camera: DirectorCamera; update: (patch: CameraPatch) => void }) {
  const { camera, update } = props
  const { position, rotation } = camera.transform
  return (
    <>
      <div className={inspector.vecRow}>
        <span className={inspector.vecTitle}>镜头</span>
        <div className={inspector.numberRow}>
          <NumberField
            label="FOV°"
            testId="camera-fov"
            value={camera.fov}
            step={1}
            min={10}
            max={120}
            onChange={(value) => update({ fov: value })}
          />
          <label className={inspector.numberField}>
            <span>画幅</span>
            <select
              data-testid="camera-aspect"
              value={camera.aspectRatio}
              onChange={(event) => {
                const value = event.currentTarget.value as AspectRatioValue
                if (ASPECT_RATIOS.includes(value)) update({ aspectRatio: value })
              }}
            >
              {ASPECT_PRESETS.map((preset) => (
                <option key={preset.value} value={preset.value}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <p className={styles.mono} data-testid="camera-spec">
        位置 ({position.map((value) => String(Math.round(value * 100) / 100)).join(', ')}) · 旋转 (
        {rotation.map((value) => String(Math.round(value * 100) / 100)).join(', ')}) · FOV {camera.fov}° ·
        画幅 {camera.aspectRatio}
      </p>
    </>
  )
}

function CameraFields(props: {
  controller: DirectorLabController
  camera: DirectorCamera
  lost: string | undefined
  onLost: (cameraId: string, label: string) => void
  onRestore: (cameraId: string) => void
}) {
  const { controller, camera, lost, onLost, onRestore } = props
  const { position, rotation } = camera.transform
  const update = (patch: CameraPatch): void => controller.actions.updateCamera(camera.id, patch)
  useTargetRemovalNotice({ controller, camera, onLost, onRestore })
  return (
    <div
      inert={camera.locked}
      className={inspector.cameraFields}
      data-testid="camera-fields"
      data-camera-id={camera.id}
    >
      <CameraViewButtons controller={controller} camera={camera} onRestore={onRestore} />
      <CameraTargetControl controller={controller} camera={camera} lost={lost} />
      <VecEditor
        title="位置"
        prefix="camera-position"
        values={position}
        step={0.1}
        onChange={(axis, value) => update({ position: patchVec(camera, 'position', axis, value) })}
      />
      <VecEditor
        title="旋转（俯仰 / 偏航 / 滚转）"
        prefix="camera-rotation"
        values={rotation}
        step={1}
        disabled={camera.targetObjectId !== undefined ? yawPitchAxes : freeAxes}
        onChange={(axis, value) => update({ rotation: patchVec(camera, 'rotation', axis, value) })}
      />
      <CameraLensFields camera={camera} update={update} />
    </div>
  )
}

export function CameraPanel({ controller }: { controller: DirectorLabController }) {
  const { project } = controller
  const [lostTargets, setLostTargets] = useState<Record<string, string>>({})
  const onLost = useCallback((cameraId: string, label: string) => {
    setLostTargets((current) => (current[cameraId] === label ? current : { ...current, [cameraId]: label }))
  }, [])
  const onRestore = useCallback((cameraId: string) => {
    setLostTargets((current) => {
      if (!(cameraId in current)) return current
      const next = { ...current }
      delete next[cameraId]
      return next
    })
  }, [])
  const active = project.cameras.find((camera) => camera.id === project.activeCameraId)
  return (
    <section className={styles.sidePanel} data-testid="director-camera-panel">
      <div className={styles.sectionHead}>
        <h3>机位与镜头</h3>
        <button
          type="button"
          className={styles.secondaryButton}
          data-testid="director-add-camera"
          onClick={() => controller.actions.addCamera()}
        >
          添加机位
        </button>
      </div>
      <CameraList controller={controller} />
      {active ? (
        <CameraFields
          controller={controller}
          camera={active}
          lost={lostTargets[active.id]}
          onLost={onLost}
          onRestore={onRestore}
        />
      ) : (
        <p className={styles.empty}>当前没有可用机位</p>
      )}
    </section>
  )
}
