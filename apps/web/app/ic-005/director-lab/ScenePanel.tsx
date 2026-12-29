'use client'

import { useEffect, useRef } from 'react'
import { panoramaCandidates } from './panorama-source.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import inspector from './StageInspector.module.css'
import styles from './DirectorLab.module.css'

function PanoramaImage({ controller }: { controller: DirectorLabController }) {
  const panorama = controller.project.scene.panorama
  const pixels = controller.panorama.status === 'ready' ? controller.panorama.pixels : null
  const canvas = useRef<HTMLCanvasElement>(null)
  const lastX = useRef<number | null>(null)
  useEffect(() => {
    const target = canvas.current
    if (!target || !pixels) return
    const source = document.createElement('canvas')
    source.width = pixels.width
    source.height = pixels.height
    const sourceContext = source.getContext('2d')
    const context = target.getContext('2d')
    if (!sourceContext || !context) return
    sourceContext.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0)
    context.clearRect(0, 0, target.width, target.height)
    context.drawImage(source, 0, 0, target.width, target.height)
  }, [pixels])
  if (!panorama || !pixels) return null
  return (
    <canvas
      ref={canvas}
      className={inspector.panoramaStrip}
      data-testid="panorama-strip"
      data-yaw={panorama.yaw}
      data-radius={panorama.radius}
      width={420}
      height={210}
      aria-label="全景观景条，左右拖动调整水平旋转"
      onPointerDown={(event) => {
        lastX.current = event.clientX
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (lastX.current === null) return
        const delta = event.clientX - lastX.current
        lastX.current = event.clientX
        controller.actions.updatePanorama({
          yaw: panorama.yaw + (delta / event.currentTarget.clientWidth) * 360,
        })
      }}
      onPointerUp={(event) => {
        lastX.current = null
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onPointerCancel={() => {
        lastX.current = null
      }}
    />
  )
}
function PanoramaStrip({ controller }: { controller: DirectorLabController }) {
  const panorama = controller.project.scene.panorama
  if (!panorama) return null
  return (
    <div className={inspector.panoramaEditor}>
      <PanoramaImage controller={controller} />
      <div className={styles.buttonRow}>
        <label>
          水平旋转
          <input
            type="range"
            aria-label="全景图水平旋转"
            min={-180}
            max={180}
            step={0.1}
            value={panorama.yaw}
            onChange={(event) =>
              controller.actions.updatePanorama({ yaw: Number(event.currentTarget.value) })
            }
          />
        </label>
        <span className={styles.mono} data-testid="panorama-yaw">
          {panorama.yaw.toFixed(0)}°
        </span>
        <label>
          全景球半径
          <input
            type="number"
            aria-label="全景球半径"
            min={10}
            max={300}
            step={1}
            value={panorama.radius}
            onChange={(event) =>
              controller.actions.updatePanorama({ radius: Number(event.currentTarget.value) })
            }
          />
        </label>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => controller.actions.updatePanorama({ yaw: 0, radius: 60 })}
        >
          重置全景
        </button>
        <button type="button" className={styles.secondaryButton} onClick={controller.actions.removePanorama}>
          移除背景
        </button>
      </div>
      <p className={styles.mono} data-testid="panorama-meta">
        {panorama.name} · {panorama.bytes} 字节 · {panorama.sourceSha256.slice(0, 12)}
      </p>
    </div>
  )
}

function PanoramaChooser({ controller }: { controller: DirectorLabController }) {
  const { scene } = controller.project
  const candidates = panoramaCandidates(controller.document)
  return (
    <div className={styles.buttonRow}>
      <label>
        全景图来源
        <select
          aria-label="全景图来源"
          disabled={controller.capturing}
          value={scene.panorama?.sourceNodeId ?? ''}
          onChange={(event) => {
            const id = event.currentTarget.value
            if (!id) controller.actions.removePanorama()
            else void controller.actions.selectPanorama(id)
          }}
        >
          <option value="">无全景图</option>
          {candidates.map((node) => (
            <option key={node.id} value={node.id}>
              {node.name}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.fileButton}>
        导入本机全景图
        <input
          type="file"
          aria-label="导入本机全景图"
          accept="image/png,image/jpeg,image/webp"
          className={styles.fileInput}
          disabled={controller.capturing}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void controller.actions.importPanorama(file)
          }}
        />
      </label>
    </div>
  )
}
export function ScenePanel({ controller }: { controller: DirectorLabController }) {
  const { scene } = controller.project
  const { updateScene } = controller.actions
  return (
    <section className={styles.sidePanel} aria-label="场景">
      <div className={styles.sectionHead}>
        <h3>场景</h3>
        <span className={styles.muted}>网格仅在预览中显示</span>
      </div>
      <div className={styles.buttonRow}>
        <label className={styles.buttonRow}>
          背景颜色
          <input
            type="color"
            value={scene.backgroundColor}
            onChange={(event) => updateScene({ backgroundColor: event.currentTarget.value })}
          />
        </label>
        <label className={styles.buttonRow}>
          <input
            type="checkbox"
            checked={scene.showGrid}
            onChange={(event) => updateScene({ showGrid: event.currentTarget.checked })}
          />
          显示网格
        </label>
      </div>
      <PanoramaChooser controller={controller} />
      {controller.panorama.status === 'error' && (
        <p role="alert" data-testid="panorama-error">
          {controller.panorama.message}
        </p>
      )}
      <PanoramaStrip controller={controller} />
    </section>
  )
}
