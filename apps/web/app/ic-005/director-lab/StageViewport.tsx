'use client'

import { useEffect, useRef } from 'react'
import { previewCanvasSize, runtimeMeshes } from './capture.ts'
import { cameraCapturePlan, type CapturePlan } from './project.ts'
import { renderDirectorPreview } from './renderer.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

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

function ViewportFrame(props: {
  controller: DirectorLabController
  width: number
  height: number
  plan: CapturePlan | null
  overview: boolean
}) {
  const { controller, width, height, plan, overview } = props
  const { project, runtime, setRenderError } = controller
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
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
        overview,
      })
      canvas.dataset.renderKey = `${overview ? 'director' : 'camera'}:${project.activeCameraId}:${project.revision}:${meshes.size}`
      canvas.dataset.ready = 'true'
      setRenderError(null)
    } catch (error) {
      canvas.dataset.ready = 'false'
      setRenderError('预览失败：' + String(error))
    }
  }, [project, runtime, overview, width, height, setRenderError])

  return (
    <div className={styles.canvasFrame}>
      <canvas
        ref={canvasRef}
        className={styles.stageCanvas}
        data-testid="director-stage-canvas"
        width={width}
        height={height}
        aria-label={overview ? '导演台视角预览' : '当前机位取景预览'}
      />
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
          模型加载中，取景预览将自动刷新…
        </div>
      )}
    </div>
  )
}

export function StageViewport({ controller }: { controller: DirectorLabController }) {
  const overview = controller.viewMode === 'director'
  const spec = previewSpec(controller.project, overview)
  return (
    <section className={styles.viewportPanel} data-testid="director-viewport">
      <ViewportToolbar controller={controller} plan={spec.plan} overview={overview} />
      <ViewportFrame
        controller={controller}
        width={spec.width}
        height={spec.height}
        plan={spec.plan}
        overview={overview}
      />
    </section>
  )
}
