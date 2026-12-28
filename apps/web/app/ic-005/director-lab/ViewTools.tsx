'use client'

import { useEffect, useRef, useState } from 'react'
import { cameraTarget } from './camera-target.ts'
import { beginGesture, orbitPoint } from './camera-controls.ts'
import { cameraBasis } from './math.ts'
import type { DirectorCamera, Vec3 } from './model.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

const faces = [
  ['前', 0, 0, 0, 0, 1],
  ['后', 0, 180, 0, 0, -1],
  ['左', 0, 90, -1, 0, 0],
  ['右', 0, -90, 1, 0, 0],
  ['顶', -90, 0, 0, 1, 0],
  ['底', 90, 0, 0, -1, 0],
] as const

function Axis({ camera }: { camera: DirectorCamera }) {
  const basis = cameraBasis(camera)
  return (
    <svg width="48" height="48" viewBox="-24 -24 48 48" aria-hidden="true">
      {['X', 'Y', 'Z'].map((axis, i) => {
        const x = 18 * basis.right[i]!
        const y = -18 * basis.up[i]!
        const color = ['#ff9893', '#80e1b4', '#8ec7ff'][i]
        return (
          <g key={axis}>
            <line x2={x * 0.77} y2={y * 0.77} stroke={color} strokeWidth={2} />
            {Math.hypot(x, y) > 8 && (
              <text fill={color} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize="10">
                {axis}
              </text>
            )}
          </g>
        )
      })}
      <circle r={3} fill="white" />
    </svg>
  )
}

export function useExpandedViewport() {
  const ref = useRef<HTMLElement>(null)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    const change = () => setExpanded(document.fullscreenElement === ref.current)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  const toggle = async () => {
    const el = ref.current
    if (!el) return
    if (document.fullscreenElement === el) return document.exitFullscreen()
    if (expanded) {
      setExpanded(false)
      return
    }
    try {
      await el.requestFullscreen()
    } catch {
      setExpanded(true)
    }
  }
  useEffect(() => {
    const onCancel = (e: Event) => {
      if (!expanded) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setExpanded(false)
    }
    const dialog = ref.current?.closest('dialog')
    dialog?.addEventListener('cancel', onCancel, true)
    return () => dialog?.removeEventListener('cancel', onCancel, true)
  }, [expanded])
  return { ref, expanded, toggle }
}

export function ViewTools({
  controller,
  guides,
  setGuides,
  screen,
}: {
  controller: DirectorLabController
  guides: boolean
  setGuides: (value: boolean) => void
  screen: ReturnType<typeof useExpandedViewport>
}) {
  const { project, actions } = controller
  const camera = project.cameras.find((c) => c.id === project.activeCameraId)
  if (!camera) return null
  const choose = ([, pitch, yaw, x, y, z]: (typeof faces)[number]) => {
    const focus = cameraTarget(project, camera) ?? orbitPoint
    const distance = beginGesture(camera, focus).distance || 5.5
    const position: Vec3 = [focus[0] + distance * x, focus[1] + distance * y, focus[2] + distance * z]
    controller.setViewMode('camera')
    actions.updateCamera(camera.id, { position, rotation: [pitch, yaw, camera.transform.rotation[2]] })
  }
  return (
    <div className={styles.viewTools}>
      <div role="group" aria-label="三维方向">
        <Axis camera={camera} />
        {faces.map((face) => (
          <button
            key={face[0]}
            type="button"
            aria-label={face[0] + '视图'}
            title={face[0] + '视图'}
            disabled={controller.capturing}
            onClick={() => choose(face)}
          >
            {face[0]}
          </button>
        ))}
      </div>
      <div>
        <button
          type="button"
          aria-pressed={guides}
          disabled={controller.viewMode === 'director'}
          onClick={() => setGuides(!guides)}
        >
          九宫格
        </button>
        <button type="button" onClick={() => void screen.toggle()}>
          {screen.expanded ? '退出全屏' : '进入全屏'}
        </button>
      </div>
    </div>
  )
}
