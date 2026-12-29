'use client'

import { useEffect } from 'react'
import {
  maskImageLoad,
  maskMarked,
  maskPointerDown,
  maskPointerMove,
  maskPointerUp,
  maskRedo,
  maskReset,
  maskSwitchSource,
  maskUndo,
} from './mask-actions.ts'
import { MASK_SOURCE_IMAGE, MASK_SOURCE_LABEL, clampBrushSize, type Probe } from './mask-drawing.ts'
import type { MaskContext } from './use-mask-controller.ts'
import styles from './MaskPanel.module.css'

export function MaskStageView(props: { controller: MaskContext }) {
  const controller = props.controller
  const size = controller.imageSize
  useEffect(() => {
    const image = controller.imageRef.current
    if (image !== null && image.complete && image.naturalWidth > 0) maskImageLoad(controller)
  }, [controller.source])
  return (
    <div className={styles.maskViewport}>
      <div
        className={styles.maskStage}
        data-testid="mask-stage"
        data-zoom={controller.zoom}
        style={
          size === null
            ? undefined
            : { width: `${size.width * controller.zoom}px`, height: `${size.height * controller.zoom}px` }
        }
      >
        <img
          key={controller.source}
          ref={controller.imageRef}
          className={styles.maskImage}
          src={MASK_SOURCE_IMAGE[controller.source]}
          alt={`合成蒙版底图 ${MASK_SOURCE_LABEL[controller.source]}`}
          draggable={false}
          onLoad={() => maskImageLoad(controller)}
        />
        {size === null ? null : (
          <canvas
            key={`${controller.source}-canvas`}
            ref={controller.canvasRef}
            className={styles.maskCanvas}
            data-testid="mask-canvas"
            width={size.width}
            height={size.height}
            onPointerDown={(event) => maskPointerDown(controller, event)}
            onPointerMove={(event) => maskPointerMove(controller, event)}
            onPointerUp={(event) => maskPointerUp(controller, event)}
            onPointerCancel={(event) => maskPointerUp(controller, event)}
          />
        )}
      </div>
    </div>
  )
}

export function MaskZoomTools(props: { controller: MaskContext }) {
  const controller = props.controller
  return (
    <>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.button}
          data-testid="mask-zoom-100"
          aria-pressed={controller.zoom === 1}
          onClick={() => controller.setZoom(1)}
        >
          原始 100%
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="mask-zoom-200"
          aria-pressed={controller.zoom === 2}
          onClick={() => controller.setZoom(2)}
        >
          放大 200%
        </button>
      </div>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.button}
          data-testid="mask-mode-paint"
          aria-pressed={controller.mode === 'paint'}
          onClick={() => controller.setMode('paint')}
        >
          绘制
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="mask-mode-erase"
          aria-pressed={controller.mode === 'erase'}
          onClick={() => controller.setMode('erase')}
        >
          擦除
        </button>
      </div>
    </>
  )
}

export function MaskBrushTools(props: { controller: MaskContext }) {
  const controller = props.controller
  return (
    <>
      <label className={styles.field}>
        <span>笔刷直径（原图像素）</span>
        <input
          className={styles.input}
          data-testid="mask-brush-size"
          type="number"
          min={2}
          max={160}
          step={2}
          value={controller.brushSize}
          onChange={(event) => {
            const next = Number(event.target.value)
            if (Number.isFinite(next)) controller.setBrushSize(clampBrushSize(next))
          }}
        />
      </label>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.button}
          data-testid="mask-undo"
          disabled={controller.history.undo === 0}
          onClick={() => maskUndo(controller)}
        >
          撤销
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="mask-redo"
          disabled={controller.history.redo === 0}
          onClick={() => maskRedo(controller)}
        >
          重做
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="mask-reset"
          onClick={() => maskReset(controller)}
        >
          清空蒙版
        </button>
      </div>
    </>
  )
}

export function MaskPreviewTools(props: { controller: MaskContext }) {
  const controller = props.controller
  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="mask-marked-button"
        onClick={() => maskMarked(controller)}
      >
        生成合成预览
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="mask-switch-source"
        onClick={() => maskSwitchSource(controller)}
      >
        切换到另一张合成底图
      </button>
    </div>
  )
}

function readoutText(probe: Probe | null): string {
  if (probe === null) return '移动指针读取任意像素蒙版值'
  return `采样点 (${probe.x}, ${probe.y})：alpha ${probe.alpha}`
}

function statusText(message: string): string {
  return message.length === 0 ? '尚未生成合成预览' : message
}

export function MaskReadouts(props: { controller: MaskContext }) {
  const controller = props.controller
  const probe = controller.probe
  const marked = controller.marked
  return (
    <>
      <p className={styles.status} data-testid="mask-pixel-count" data-count={controller.pixelCount}>
        蒙版像素：{controller.pixelCount}
      </p>
      <p
        className={styles.status}
        data-testid="mask-readout"
        data-x={probe === null ? '' : probe.x}
        data-y={probe === null ? '' : probe.y}
        data-alpha={probe === null ? '' : probe.alpha}
      >
        {readoutText(probe)}
      </p>
      <p
        className={styles.status}
        data-testid="mask-status"
        data-state={controller.message.startsWith('蒙版底图尺寸无效') ? 'error' : 'ok'}
      >
        {statusText(controller.message)}
      </p>
      {marked === null ? null : (
        <div>
          <span className={styles.muted}>合成预览（底图 + 蒙版 + 边框）：</span>
          <img
            className={styles.markedPreview}
            data-testid="mask-marked"
            data-width={marked.width}
            data-height={marked.height}
            src={marked.url}
            alt="蒙版合成预览"
          />
        </div>
      )}
    </>
  )
}
