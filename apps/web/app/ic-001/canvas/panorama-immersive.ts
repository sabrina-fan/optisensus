import { paintCanvas } from '../../ic-004/panorama-lab/panorama-canvas.ts'
import {
  dragPanoramaView,
  zoomPanoramaView,
  type PanoramaView,
} from '../../ic-004/panorama-lab/panorama-view.ts'
import styles from './PanoramaPreview.module.css'

function createViewer() {
  const dialog = document.createElement('dialog')
  dialog.className = styles.viewer!
  dialog.setAttribute('aria-label', '全景沉浸查看')
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-label', '拖动旋转，滚轮缩放')
  const exit = document.createElement('button')
  exit.type = 'button'
  exit.textContent = '退出沉浸查看'
  dialog.append(canvas, exit)
  document.body.append(dialog)
  return { dialog, canvas, exit }
}

// 页内模态查看与系统全屏权限无关。只持有预览已经校验的像素。
export function openPanorama(image: ImageData, initial: PanoramaView, done: (view: PanoramaView) => void) {
  const { dialog, canvas, exit } = createViewer()
  let view = initial
  let frame = 0
  function draw() {
    frame = 0
    paintCanvas(canvas, image, view)
  }
  function schedule(next: PanoramaView) {
    view = next
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function resize() {
    const { width, height } = dialog.getBoundingClientRect()
    const scale = Math.min(1, 800 / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    schedule(view)
  }
  function dispose() {
    window.removeEventListener('resize', resize)
    cancelAnimationFrame(frame)
    canvas.width = 0
    dialog.close()
    dialog.remove()
  }
  function finish() {
    dispose()
    done(view)
  }
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId)
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId))
      schedule(dragPanoramaView(view, e.movementX, e.movementY, canvas.getBoundingClientRect()))
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    schedule(zoomPanoramaView(view, Math.sign(e.deltaY) * 4))
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    finish()
  }
  dialog.onclick = (e) => {
    if (e.target === dialog) finish()
  }
  exit.onclick = finish
  dialog.showModal()
  window.addEventListener('resize', resize)
  resize()
  return dispose
}
