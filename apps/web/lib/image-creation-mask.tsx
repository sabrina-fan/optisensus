'use client'
import { useMemo, useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  markedPrompt,
  readEditImage,
  type EditTarget,
  type EditSource,
  type ImageEdit,
} from './image-creation-edit.ts'
import styles from './image-creation-mask.module.css'

type Props = {
  system?: string | undefined
  target: EditTarget
  disabled: boolean
  onConfirm: (edit: ImageEdit) => Promise<void>
}
type Point = { x: number; y: number }

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法绘制标记图')
  return context
}

function makeFile(image: ImageBitmap, layer: HTMLCanvasElement) {
  const output = surface(image.width, image.height)
  output.drawImage(image, 0, 0)
  output.fillStyle = 'rgba(37,99,235,0.38)'
  output.fillRect(0, 0, image.width, image.height)
  output.globalCompositeOperation = 'destination-in'
  output.drawImage(layer, 0, 0)
  output.globalCompositeOperation = 'destination-over'
  output.drawImage(image, 0, 0)
  return new Promise<File>((resolve, reject) =>
    output.canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], 'mask-edit.png', { type: 'image/png' }))
      else reject(new Error('无法生成标记图'))
    }, 'image/png'),
  )
}

function useBrush(image: ImageBitmap) {
  const view = useRef<HTMLCanvasElement>(null)
  const [layer] = useState(() => surface(image.width, image.height))
  const [size, setSize] = useState(100)
  const [erase, setErase] = useState(false)
  const [painted, setPainted] = useState(false)
  const last = useRef<Point | null>(null)
  const render = useCallback(() => {
    const ctx = view.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, image.width, image.height)
    ctx.drawImage(image, 0, 0)
    ctx.globalAlpha = 0.38
    ctx.drawImage(layer.canvas, 0, 0)
    ctx.globalAlpha = 1
  }, [image, layer])
  useEffect(render, [render])
  function paint(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget
    if (event.type === 'pointermove' && !canvas.hasPointerCapture(event.pointerId)) return
    const rect = canvas.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * image.width) / rect.width
    const y = ((event.clientY - rect.top) * image.height) / rect.height
    layer.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    layer.lineWidth = size
    layer.lineCap = 'round'
    layer.strokeStyle = '#2563eb'
    layer.beginPath()
    if (last.current) {
      layer.moveTo(last.current.x, last.current.y)
      layer.lineTo(x, y)
      layer.stroke()
    } else {
      layer.fillStyle = '#2563eb'
      layer.arc(x, y, size / 2, 0, 2 * Math.PI)
      layer.fill()
    }
    last.current = { x, y }
    render()
  }
  function stop() {
    last.current = null
    setPainted(layer.getImageData(0, 0, image.width, image.height).data.some((v, i) => i % 4 === 3 && v > 0))
  }
  function reset() {
    layer.clearRect(0, 0, image.width, image.height)
    setPainted(false)
    render()
  }
  return { view, layer, size, setSize, erase, setErase, painted, reset, paint, stop }
}

function MaskForm({
  image,
  target,
  disabled,
  onConfirm,
  system,
  close,
}: Props & { image: ImageBitmap; close: () => void }) {
  const brush = useBrush(image)
  const [prompt, setPrompt] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    setWorking(true)
    setError('')
    try {
      const marked = await makeFile(image, brush.layer.canvas)
      await onConfirm({ prompt, marked })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : '重绘失败')
      setWorking(false)
    }
  }
  return (
    <fieldset className={styles.editor} data-testid="mask-editor" disabled={disabled || working}>
      <legend>局部重绘</legend>
      <Drawing image={image} brush={brush} disabled={disabled || working} />
      <label>
        修改要求
        <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </label>
      {system && prompt.trim() ? <p className={styles.prompt}>{markedPrompt(prompt, system)}</p> : null}
      <small>
        仅上传蓝色标记图 · {target.profileKey} v{target.configVersion} · {target.aspectRatio} · 1 张 ·
        使用工作空间预算
      </small>
      {error ? <span role="alert">{error}</span> : null}
      <div>
        <button type="button" onClick={close}>
          取消
        </button>
        <button type="button" disabled={!prompt.trim() || !brush.painted} onClick={() => void confirm()}>
          {working ? '正在提交…' : '确认重绘'}
        </button>
      </div>
    </fieldset>
  )
}

export function ImageCreationMask(props: Props) {
  const { image, setImage, loading, error, open } = useOriginal(props.target)
  if (image) return <MaskForm {...props} image={image} close={() => setImage(undefined)} />
  return (
    <div>
      <button
        type="button"
        className={styles.open}
        disabled={loading || props.disabled}
        onClick={() => void open()}
      >
        {loading ? '读取原图…' : '局部重绘'}
      </button>
      {error ? <span role="alert">{error}</span> : null}
    </div>
  )
}

function Drawing({
  image,
  brush,
  disabled,
}: {
  image: ImageBitmap
  brush: ReturnType<typeof useBrush>
  disabled: boolean
}) {
  return (
    <>
      {' '}
      <canvas
        ref={brush.view}
        width={image.width}
        height={image.height}
        aria-label="涂抹需要修改的区域"
        onPointerDown={(e) => {
          if (!disabled && e.isPrimary) {
            e.currentTarget.setPointerCapture(e.pointerId)
            brush.paint(e)
          }
        }}
        onPointerMove={brush.paint}
        onPointerUp={brush.stop}
        onPointerCancel={brush.stop}
      />
      <div>
        <label>
          笔刷 {brush.size}px{' '}
          <input
            type="range"
            min="8"
            max="160"
            step="2"
            value={brush.size}
            onChange={(e) => brush.setSize(e.target.valueAsNumber)}
          />
        </label>
        <button type="button" aria-pressed={brush.erase} onClick={() => brush.setErase(!brush.erase)}>
          {brush.erase ? '切换画笔' : '橡皮擦'}
        </button>
        <button type="button" onClick={brush.reset}>
          清空标记
        </button>
      </div>
    </>
  )
}

function useOriginal(source: EditSource) {
  const [image, setImage] = useState<ImageBitmap>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      image?.close()
    }
  }, [image])
  async function open() {
    setLoading(true)
    setError('')
    try {
      const next = await readEditImage(source)
      if (mounted.current) setImage(next)
      else next.close()
    } catch (e) {
      setError(e instanceof Error ? e.message : '原图读取失败')
    } finally {
      setLoading(false)
    }
  }

  return { image, setImage, loading, error, open }
}

export function ImageEditPreview({ source, transform }: { source: EditSource; transform?: string }) {
  const { image, setImage, loading, error, open } = useOriginal(source)
  const view = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (image) view.current?.getContext('2d')?.drawImage(image, 0, 0)
  }, [image])
  const title = transform ? '预览视角' : '查看成图'
  const style = useMemo(() => ({ transform }), [transform])
  return (
    <div className={styles.preview}>
      {image ? (
        <canvas
          style={style}
          ref={view}
          width={image.width}
          height={image.height}
          aria-label={transform ? '原图视角预览' : '已归档成图'}
        />
      ) : null}
      <button
        className={styles.open}
        type="button"
        disabled={loading}
        onClick={() => (image ? setImage(undefined) : void open())}
      >
        {image ? '收起预览' : loading ? '加载中…' : title}
      </button>
      {error ? <span role="alert">{error}</span> : null}
    </div>
  )
}
