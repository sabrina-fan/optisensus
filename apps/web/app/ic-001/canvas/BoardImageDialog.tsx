import { useMemo, useEffect, useRef, useState, type PointerEvent } from 'react'
import { resized, type Rect, type Process, type ImageTool } from './board-image.ts'
import styles from './Board.module.css'
import s from './BoardImage.module.css'
type DialogProps = {
  selection: { tool: ImageTool; src: string }
  busy: boolean
  error: string
  close: () => void
  apply: (img: HTMLImageElement, op: Process) => void
}
function useOptions(tool: ImageTool) {
  const [img, loaded] = useState<HTMLImageElement>()
  const [failed, fail] = useState(false)
  const [rect, change] = useState<Rect>({ x: 0, y: 0, width: 1, height: 1 })
  const [rows, setRows] = useState(2)
  const [columns, setColumns] = useState(2)
  const [edge, target] = useState(2048)
  const [method, select] = useState('high')

  function operation(): Process {
    if (tool === '切图') return { kind: tool, rows, columns }
    if (tool === '裁剪') return { kind: tool, rect }
    return { kind: '本地放大', edge, method }
  }
  const w = img?.naturalWidth ?? 0,
    h = img?.naturalHeight ?? 0
  const result = resized(w || 1, h || 1, edge)
  const tooSmall = tool === '本地放大' && edge <= Math.max(w, h)

  return {
    img,
    loaded,
    failed,
    fail,
    rect,
    change,
    rows,
    setRows,
    columns,
    setColumns,
    edge,
    target,
    method,
    select,
    operation,
    w,
    h,
    result,
    tooSmall,
    tool,
  }
}
type Options = ReturnType<typeof useOptions>
function Picture({ options, src }: { options: Options; src: string }) {
  const { img, loaded, fail, rect, change, rows, columns, target, w, h, tool } = options
  const gridStyle = useMemo(
    () => ({
      backgroundSize: 100 / Math.max(1, columns) + '% ' + 100 / Math.max(1, rows) + '%',
    }),
    [columns, rows],
  )
  return (
    <div className={s.preview}>
      <div className={s.picture}>
        <img
          alt="原图预览"
          draggable={false}
          src={src}
          onError={() => fail(true)}
          onLoad={(e) => {
            const image = e.currentTarget
            loaded(image)
            const { naturalWidth: width, naturalHeight: height } = image
            change({ x: 0, y: 0, width, height })
            if (Math.max(width, height) >= 2048) target(4096)
          }}
        />
        {img && tool === '裁剪' && <CropOverlay w={w} h={h} rect={rect} change={change} />}
        {img && tool === '切图' && <div className={s.grid} style={gridStyle} />}
      </div>
    </div>
  )
}
function Grid({ h, w, rows, columns, setRows, setColumns }: Options) {
  return (
    <>
      <label>
        行数
        <input
          type="number"
          required
          min={1}
          max={Math.min(h, 12)}
          value={rows}
          onChange={(e) => setRows(Number(e.target.value))}
        />
      </label>
      <label>
        列数
        <input
          type="number"
          required
          min={1}
          max={Math.min(w, 12)}
          value={columns}
          onChange={(e) => setColumns(Number(e.target.value))}
        />
      </label>
      <p>按行生成 {rows * columns} 个节点，边缘像素完整保留。</p>
    </>
  )
}
function Scale({ edge, target, method, select, tooSmall, result }: Options) {
  return (
    <>
      <label>
        目标长边
        <select value={edge} onChange={(e) => target(Number(e.target.value))}>
          {[1024, 2048, 4096].map((n) => (
            <option key={n} value={n}>
              {n / 1024}K
            </option>
          ))}
        </select>
      </label>
      <label>
        插值方式
        <select value={method} onChange={(e) => select(e.target.value)}>
          <option value="high">高清插值</option>
          <option value="linear">双线性</option>
          <option value="nearest">最近邻</option>
        </select>
      </label>
      <p>{tooSmall ? '原图已达到目标尺寸，无需放大。' : result.width + ' × ' + result.height + ' px'}</p>
    </>
  )
}
export function ImageDialog({ selection: { tool, src }, busy, error, close, apply }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const options = useOptions(tool)
  const canApply = canSubmit(options, busy)
  const { img, w, h, operation, failed } = options
  return (
    <dialog
      data-panel
      ref={dialog}
      aria-label={tool}
      className={styles.dialog + ' ' + s.modal}
      onCancel={close}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault()
      }}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (img && canApply) apply(img, operation())
        }}
      >
        <header>
          <strong>{tool}</strong>
          <span>{img && w + ' × ' + h + ' px'}</span>
          <button type="button" onClick={close}>
            取消
          </button>
        </header>
        <div className={s.body}>
          <Picture options={options} src={src} />
          <fieldset disabled={busy || !img}>
            <Fields {...options} />
            <button type="submit" disabled={!canApply} className={styles.primary}>
              {busy ? '处理中…' : '确认' + (tool === '本地放大' ? '放大' : tool)}
            </button>
          </fieldset>
        </div>
        {(failed || error) && <p role="alert">{failed ? '原图读取失败，请检查素材权限。' : error}</p>}
      </form>
    </dialog>
  )
}

function CropInputs({ w, h, rect, change }: Options) {
  return (
    <>
      <p>拖动框选，或输入像素范围。</p>
      {(['x', 'y', 'width', 'height'] as const).map((key, i) => (
        <label key={key}>
          {['左边距', '上边距', '宽度', '高度'][i]}
          <input
            type="number"
            min={i < 2 ? 0 : 1}
            max={[w - 1, h - 1, w - rect.x, h - rect.y][i]}
            value={rect[key]}
            required
            onChange={(e) => change({ ...rect, [key]: Number(e.target.value) })}
          />
        </label>
      ))}
    </>
  )
}
function CropOverlay({
  w,
  h,
  rect,
  change,
}: {
  w: number
  h: number
  rect: Rect
  change: (r: Rect) => void
}) {
  const origin = useRef<{ x: number; y: number } | null>(null)
  function at(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.round(w * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))),
      y: Math.round(h * Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))),
    }
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    const a = origin.current
    if (!a) return
    const p = at(e)
    if (a.x === p.x || a.y === p.y) return
    change({
      x: Math.min(a.x, p.x),
      y: Math.min(a.y, p.y),
      width: Math.abs(a.x - p.x),
      height: Math.abs(a.y - p.y),
    })
  }
  const rectStyle = useMemo(
    () => ({
      left: (100 * rect.x) / w + '%',
      top: (100 * rect.y) / h + '%',
      width: (100 * rect.width) / w + '%',
      height: (100 * rect.height) / h + '%',
    }),
    [rect, w, h],
  )
  return (
    <div
      className={s.crop}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        origin.current = at(e)
      }}
      onPointerMove={drag}
      onPointerUp={drag}
      onLostPointerCapture={() => {
        origin.current = null
      }}
    >
      <i style={rectStyle} />
    </div>
  )
}

function canSubmit(options: Options, busy: boolean) {
  return !busy && !options.tooSmall
}

function Fields(options: Options) {
  if (options.tool === '裁剪') return <CropInputs {...options} />
  if (options.tool === '切图') return <Grid {...options} />
  return <Scale {...options} />
}
