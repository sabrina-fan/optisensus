import { openPanorama } from './panorama-immersive.ts'
import preview from './PanoramaPreview.module.css'
import { usePixels } from './use-panorama-pixels.ts'
import { draftFields, nodeDraft } from './node-prompt.ts'
import { BoardReferences, useReferences } from './BoardReferences.tsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CanvasMediaSummary, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import {
  defaultCameraControl,
  parseCameraControl,
  FOCAL_LENGTHS,
  APERTURES,
  CAMERA_PROFILES,
  LENS_PROFILES,
} from '../../../lib/camera/camera-control.ts'
import {
  defaultPanoramaView,
  dragPanoramaView,
  parsePanoramaView,
  zoomPanoramaView,
  type PanoramaView,
} from '../../ic-004/panorama-lab/panorama-view.ts'
import { paintCanvas } from '../../ic-004/panorama-lab/panorama-canvas.ts'
import type { Board } from './use-board.ts'
import styles from './Board.module.css'

function Camera({ node }: { node: CanvasNode }) {
  const saved = parseCameraControl(node.metadata.cameraControl)
  const camera = saved.ok ? saved.value : defaultCameraControl()
  return (
    <fieldset>
      <legend>摄像机</legend>
      <label>
        <input type="checkbox" name="enabled" defaultChecked={camera.enabled} />
        启用相机
      </label>
      <label>
        机身
        <select name="camera" defaultValue={camera.camera}>
          {CAMERA_PROFILES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <label>
        镜头
        <select name="lens" defaultValue={camera.lens}>
          {LENS_PROFILES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <label>
        焦距
        <select name="focal" defaultValue={camera.focalLength}>
          {FOCAL_LENGTHS.map((n) => (
            <option key={n} value={n}>
              {n} mm
            </option>
          ))}
        </select>
      </label>
      <label>
        光圈
        <select name="aperture" defaultValue={camera.aperture}>
          {APERTURES.map((n) => (
            <option key={n} value={n}>
              f/{n}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  )
}

function usePanoramaPreview(
  image: ImageData | undefined,
  view: PanoramaView,
  change: (v: PanoramaView) => void,
) {
  const ref = useRef<HTMLCanvasElement>(null)
  const enter = useRef<HTMLButtonElement>(null)
  const dismiss = useRef<(() => void) | undefined>(undefined)
  function expand() {
    if (!image || dismiss.current || enter.current?.matches(':disabled')) return
    dismiss.current = openPanorama(image, view, (next) => {
      dismiss.current = undefined
      change(next)
      enter.current?.focus({ preventScroll: true })
    })
  }
  useLayoutEffect(() => {
    const canvas = ref.current
    return () => {
      dismiss.current?.()
      dismiss.current = undefined
      canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [image])
  useLayoutEffect(() => {
    if (ref.current && image) paintCanvas(ref.current, image, view)
  }, [image, view])
  return { ref, enter, expand }
}

function Panorama({
  node,
  media,
  view,
  change,
}: {
  node: CanvasNode
  media: CanvasMediaSummary[]
  view: PanoramaView
  change: (v: PanoramaView) => void
}) {
  const file = media.find((entry) => entry.storageKey === node.metadata.storageKey)
  const result = usePixels(node, file)
  const image = result?.image
  const { ref, enter, expand } = usePanoramaPreview(image, view, change)
  return (
    <>
      {!result && <p role="status">正在加载全景图…</p>}
      {result && !image && <p role="alert">无法预览全景图，请检查图片格式、访问权限或画布版本。</p>}
      {image && (
        <div className={preview.preview}>
          <canvas
            onDoubleClick={expand}
            ref={ref}
            width={420}
            height={236}
            aria-label="拖动旋转全景"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                change(
                  dragPanoramaView(view, e.movementX, e.movementY, e.currentTarget.getBoundingClientRect()),
                )
            }}
            onWheel={(e) => change(zoomPanoramaView(view, Math.sign(e.deltaY) * 4))}
          />
          <button type="button" ref={enter} className={preview.enter} onClick={expand}>
            沉浸式查看
          </button>
        </div>
      )}
      {(['yaw', 'pitch', 'fov'] as const).map((key, i) => (
        <label key={key}>
          {['水平角', '俯仰角', '视野'][i]} {Math.round(view[key])}°
          <input
            type="range"
            min={[-180, -90, 25][i]}
            max={[180, 90, 110][i]}
            value={view[key]}
            onChange={(e) => change({ ...view, [key]: Number(e.target.value) })}
          />
        </label>
      ))}
    </>
  )
}

function formText(form: FormData, key: string) {
  const value = form.get(key)
  return typeof value === 'string' ? value : ''
}
function updated(node: CanvasNode, form: FormData, view: PanoramaView) {
  const metadata = { ...node.metadata }
  const title = formText(form, 'title').trim() || node.title
  if (form.has('content')) {
    const value = formText(form, 'content')
    if (node.type === 'text') metadata.content = value
    else Object.assign(metadata, draftFields(node, value))
  }
  if (!form.has('camera')) return { ...node, title, metadata }
  metadata.cameraControl = {
    enabled: form.has('enabled'),
    camera: form.get('camera'),
    lens: form.get('lens'),
    focalLength: Number(form.get('focal')),
    aperture: Number(form.get('aperture')),
  }
  if (form.has('panorama')) {
    metadata.panoramaProjection = 'equirectangular'
    metadata.panoramaView = view
    return { ...node, title, metadata, type: 'panorama' }
  }
  delete metadata.panoramaView
  delete metadata.panoramaProjection
  return { ...node, title, metadata, type: 'image' }
}

export function BoardInspector({ node, b, close }: { node: CanvasNode; b: Board; close: () => void }) {
  const references = useReferences(b, node)
  const dialog = useRef<HTMLDialogElement>(null)
  const [panorama, set] = useState(node.type === 'panorama')
  const saved = parsePanoramaView(node.metadata.panoramaView)
  const [view, change] = useState(saved.ok ? saved.value : defaultPanoramaView())
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const content = node.type === 'text' ? node.metadata.content : nodeDraft(node)
  return (
    <dialog ref={dialog} className={styles.dialog} aria-label="节点属性" onCancel={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          references.apply(updated(node, new FormData(e.currentTarget), view))
          close()
        }}
      >
        <header>
          <strong>节点属性</strong>
          <button type="button" onClick={close}>
            关闭
          </button>
        </header>
        <fieldset disabled={b.locked}>
          <label>
            节点名称
            <input name="title" required maxLength={2000} defaultValue={node.title} />
          </label>
          {!['group', 'director'].includes(node.type) && (
            <label>
              {node.type === 'text' ? '正文' : '创作要求'}
              <textarea name="content" rows={4} defaultValue={typeof content === 'string' ? content : ''} />
            </label>
          )}
          {['image', 'panorama'].includes(node.type) && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={panorama}
                  onChange={(e) => set(e.target.checked)}
                  name="panorama"
                />
                全景图
              </label>
              {panorama && <Panorama node={node} media={b.snapshot.media} view={view} change={change} />}
              <Camera node={node} />
            </>
          )}
          <BoardReferences {...references} />
          <button className={styles.primary} type="submit">
            应用修改
          </button>
        </fieldset>
      </form>
    </dialog>
  )
}
