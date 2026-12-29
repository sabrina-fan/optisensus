'use client'

import { pointerSelection } from './viewport-pick.ts'
import { Axis, useExpandedViewport, ViewTools } from './ViewTools.tsx'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { beginGesture, gesturePatch, orbitPoint, wheelPatch, type CameraGesture } from './camera-controls.ts'
import { cameraTarget } from './camera-target.ts'
import { previewCanvasSize, runtimeMeshes } from './capture.ts'
import { cameraCapturePlan, type CapturePlan } from './project.ts'
import { releaseCrowdDrag } from './draw-models.ts'
import { renderDirectorPreview } from './renderer.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import styles from './StageViewport.module.css'

function previewSpec(
  project: DirectorLabController['project'],
  overview: boolean,
): { width: number; height: number; plan: CapturePlan | null } {
  if (overview) return { width: 960, height: 540, plan: null }
  const active = project.cameras.find((camera) => camera.id === project.activeCameraId)
  if (!active) return { width: 960, height: 540, plan: null }
  const plan = cameraCapturePlan(project, active.id)
  return { ...previewCanvasSize(plan.width, plan.height), plan }
}

function ViewportToolbar(props: {
  controller: DirectorLabController
  plan: CapturePlan | null
  overview: boolean
}) {
  const { controller, plan, overview } = props
  const { project, viewMode } = controller
  return (
    <div className={styles.viewportBar}>
      <div className={styles.tabs} role="group" aria-label="视图切换">
        <button
          type="button"
          className={viewMode === 'camera' ? styles.tabActive : styles.tab}
          data-testid="director-view-camera"
          aria-pressed={viewMode === 'camera'}
          onClick={() => controller.setViewMode('camera')}
        >
          机位取景
        </button>
        <button
          type="button"
          className={viewMode === 'director' ? styles.tabActive : styles.tab}
          data-testid="director-view-overview"
          aria-pressed={viewMode === 'director'}
          onClick={() => controller.setViewMode('director')}
        >
          导演台视角
        </button>
      </div>
      <span
        className={styles.viewSpec}
        data-testid="director-view-status"
        data-view={viewMode}
        data-active-camera={project.activeCameraId}
        data-revision={project.revision}
      >
        {overview
          ? '导演台视角：显示机位位置与场景关系'
          : plan
            ? `当前机位：${plan.camera.name} · FOV ${plan.camera.fov}° · ${plan.camera.aspectRatio} · 取景 ${plan.width}×${plan.height}`
            : '当前机位无效'}
      </span>
    </div>
  )
}

function panoramaSuffix(project: DirectorLabController['project'], status: string) {
  const panorama = project.scene.panorama
  return panorama
    ? ['', 'pano-' + panorama.sourceSha256.slice(0, 8), panorama.yaw, panorama.radius, status].join(':')
    : ''
}
type ControllerRef = { current: DirectorLabController }
type GestureRef = { current: CameraGesture | null }

function stageCamera(controller: DirectorLabController) {
  return controller.project.cameras.find((item) => item.id === controller.project.activeCameraId)
}

function startStageGesture(
  event: PointerEvent,
  canvas: HTMLCanvasElement,
  latest: ControllerRef,
  gesture: GestureRef,
) {
  if (event.button > 2) return
  const current = latest.current
  const camera = stageCamera(current)
  if (!camera) return
  const focus = cameraTarget(current.project, camera) ?? orbitPoint
  gesture.current = {
    ...beginGesture(camera, focus, event.button !== 0 || event.shiftKey),
    startClientX: event.clientX,
    startClientY: event.clientY,
  }
  canvas.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function moveStageGesture(event: PointerEvent, latest: ControllerRef, gesture: GestureRef) {
  const active = gesture.current
  if (!active) return
  latest.current.actions.updateCamera(
    active.cameraId,
    gesturePatch(active, event.clientX - active.startClientX, event.clientY - active.startClientY),
  )
}

function endStageGesture(event: PointerEvent, canvas: HTMLCanvasElement, gesture: GestureRef) {
  if (!gesture.current) return
  gesture.current = null
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
}

function wheelStage(event: WheelEvent, latest: ControllerRef) {
  if (!event.deltaY) return
  event.preventDefault()
  const current = latest.current
  const camera = stageCamera(current)
  if (!camera) return
  if (current.viewMode !== 'camera') current.setViewMode('camera')
  const focus = cameraTarget(current.project, camera) ?? orbitPoint
  current.actions.updateCamera(camera.id, wheelPatch(beginGesture(camera, focus), event.deltaY))
}

function bindViewportControls(
  canvas: HTMLCanvasElement,
  latest: ControllerRef,
  gesture: GestureRef,
  setDragging: (active: boolean) => void,
) {
  const start = (event: PointerEvent) => startStageGesture(event, canvas, latest, gesture)
  const { move, end } = pointerSelection(
    canvas,
    latest,
    gesture,
    (event) => {
      setDragging(true)
      moveStageGesture(event, latest, gesture)
    },
    (event) => {
      setDragging(false)
      endStageGesture(event, canvas, gesture)
    },
  )
  const wheel = (event: WheelEvent) => wheelStage(event, latest)
  const menu = (event: Event) => event.preventDefault()
  canvas.addEventListener('pointerdown', start)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)
  canvas.addEventListener('lostpointercapture', end)
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('contextmenu', menu)
  return () => {
    releaseCrowdDrag(canvas)
    canvas.removeEventListener('pointerdown', start)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('pointerup', end)
    canvas.removeEventListener('pointercancel', end)
    canvas.removeEventListener('lostpointercapture', end)
    canvas.removeEventListener('wheel', wheel)
    canvas.removeEventListener('contextmenu', menu)
  }
}

function useViewportControls(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  controller: DirectorLabController,
) {
  const [dragging, setDragging] = useState(false)
  const latest = useRef(controller)
  const gesture = useRef<CameraGesture | null>(null)
  latest.current = controller
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    return bindViewportControls(canvas, latest, gesture, setDragging)
  }, [canvasRef])
  return dragging
}

type FrameProps = {
  thirds: boolean
  controller: DirectorLabController
  width: number
  height: number
  plan: CapturePlan | null
  overview: boolean
}
function frameStyle(width: number, height: number) {
  return { '--frame-aspect': width / height } as CSSProperties
}

function usePreviewCanvas({ controller, width, height, overview, thirds }: FrameProps) {
  const { project, runtime, setRenderError } = controller
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragging = useViewportControls(canvasRef, controller)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const meshes = runtimeMeshes(project, runtime)
    try {
      renderDirectorPreview(canvas, {
        width,
        height,
        project,
        cameraId: project.activeCameraId,
        meshes,
        dragging,
        overview,
        thirds,
        ...(controller.panorama.status === 'ready' ? { panorama: controller.panorama.pixels } : {}),
      })
      const suffix = panoramaSuffix(project, controller.panorama.status)
      canvas.dataset.renderKey = `${overview ? 'director' : 'camera'}:${project.activeCameraId}:${project.revision}:${meshes.size}${suffix}`
      canvas.dataset.ready = 'true'
      setRenderError(null)
    } catch (error) {
      canvas.width = width
      canvas.dataset.ready = 'false'
      setRenderError('预览失败：' + String(error))
    }
  }, [project, runtime, overview, width, height, setRenderError, controller.panorama, thirds, dragging])

  return canvasRef
}

function ViewportFrame(props: FrameProps) {
  const { controller, width, height, plan, overview } = props
  const { project } = controller
  const active = project.cameras.find((c) => c.id === project.activeCameraId)
  const canvasRef = usePreviewCanvas(props)
  return (
    <div className={styles.canvasFrame} style={frameStyle(width, height)}>
      <div className={styles.frameMask} data-testid="director-frame-mask">
        <canvas
          ref={canvasRef}
          className={styles.stageCanvas}
          data-testid="director-stage-canvas"
          width={width}
          height={height}
          aria-label={overview ? '导演台视角预览' : '当前机位取景预览'}
          title={overview ? '拖动可切到当前机位取景' : '拖动旋转 · Shift 或右键拖动平移 · 滚轮缩放'}
        />
      </div>
      {active && <Axis camera={active} />}
      <span className={styles.frameTag} data-testid="director-stage-badge">
        {overview ? '导演台视角' : '机位取景'}
      </span>
      {!overview && plan && (
        <span className={styles.frameTagRight} data-testid="director-output-spec">
          {plan.filename} · {plan.width}×{plan.height} PNG
        </span>
      )}
      {!controller.stageReady && (
        <div className={styles.loadingOverlay} data-testid="stage-pending">
          {controller.loading ? '模型加载中，取景预览将自动刷新…' : '预览暂不可用'}
        </div>
      )}
    </div>
  )
}

export function StageViewport({ controller }: { controller: DirectorLabController }) {
  const overview = controller.viewMode === 'director'
  const screen = useExpandedViewport()
  const [guides, setGuides] = useState(true)
  const spec = previewSpec(controller.project, overview)
  return (
    <section
      ref={screen.ref}
      data-expanded={screen.expanded}
      className={styles.viewportPanel}
      data-testid="director-viewport"
    >
      <ViewportToolbar controller={controller} plan={spec.plan} overview={overview} />
      <ViewportFrame
        thirds={guides}
        controller={controller}
        width={spec.width}
        height={spec.height}
        plan={spec.plan}
        overview={overview}
      />
      <ViewTools controller={controller} screen={screen} guides={guides} setGuides={setGuides} />
    </section>
  )
}
