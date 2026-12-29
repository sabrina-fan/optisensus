'use client'
import { useState } from 'react'
import type { DirectorLabController } from './use-director-lab.ts'
import { curves, type Field, type Key } from './model.ts'
import { channels, editKey, defaultTimeline, valueAt } from './motion.ts'
import { itemKey, sceneItems, type Item } from './object-actions.ts'
import { mutateProject } from './project.ts'
import type { Vec3 } from './model.ts'
import style from './MotionPanel.module.css'

const labels = { position: '位置', rotation: '旋转', scale: '缩放', fov: '视野角度' }
const speeds = ['匀速', '缓入', '缓出', '缓入缓出']
type Props = { controller: DirectorLabController }
function Duration({ controller: c }: Props) {
  const { motion: m } = c
  const [seconds, setSeconds] = useState('')
  return (
    <form
      className={style.row}
      onSubmit={(e) => {
        e.preventDefault()
        const frames = Math.round(Number(seconds) * 30)
        if (frames < 1 || frames > 18000) return
        m.pause()
        c.actions.editTimeline((p) =>
          mutateProject(p, (d) => {
            const keys = d.timeline?.keys ?? []
            if (keys.some((k) => k.frame > frames))
              throw new Error('缩短后会丢失关键帧，请先移动或删除末尾关键帧')
            d.timeline = { frames, keys }
          }),
        )
        setSeconds('')
      }}
    >
      <label>
        时长（秒）{' '}
        <input
          type="number"
          required
          min={0.033}
          max={600}
          step="any"
          value={seconds}
          placeholder={(m.frames / 30).toFixed(2)}
          onChange={(e) => setSeconds(e.target.value)}
        />
      </label>
      <button type="submit">设置时长</button>
    </form>
  )
}
function Transport({ controller: c }: Props) {
  const m = c.motion
  return (
    <>
      <div className={style.row}>
        <button type="button" onClick={m.toggle}>
          {m.playing ? '暂停分镜' : '播放分镜'}
        </button>
        <button type="button" onClick={() => m.seek(0)}>
          回到起点
        </button>
        <span className={style.clock}>
          {(m.frame / 30).toFixed(2)} / {(m.frames / 30).toFixed(2)} 秒
        </span>
        <label>
          <input
            type="checkbox"
            checked={m.loop}
            onChange={(e) => {
              m.pause()
              m.setLoop(e.target.checked)
            }}
          />
          循环播放
        </label>
        <label>
          <input
            type="checkbox"
            checked={m.auto}
            onChange={(e) => {
              m.pause()
              m.setAuto(e.target.checked)
            }}
          />
          自动关键帧
        </label>
      </div>
      <input
        className={style.scrub}
        aria-label="分镜播放头"
        type="range"
        min={0}
        max={m.frames}
        value={m.frame}
        onChange={(e) => m.seek(e.target.valueAsNumber)}
      />
    </>
  )
}

function Track({
  controller: c,
  item,
  active,
  choose,
}: Props & { item: Item; active: boolean; choose: (k?: Key) => void }) {
  const { frames, frame } = c.motion
  const keys = c.project.timeline?.keys.filter((k) => k.target === itemKey(item)) ?? []
  const positions = new Set(keys.map((k) => k.frame))
  return (
    <div className={style.track}>
      <button
        type="button"
        aria-label={item.name + ' · 分镜轨道'}
        aria-pressed={active}
        onClick={() => choose()}
        title={item.name}
      >
        {item.name}
      </button>
      <div className={style.rail}>
        <span className={style.cursor} style={offset(frame, frames)} />
        {Array.from(positions).map((t) => {
          const text =
            item.name +
            ' ' +
            t +
            ' 帧 ' +
            keys
              .filter((k) => k.frame === t)
              .map((k) => labels[k.field])
              .join('、')
          return (
            <button
              type="button"
              className={style.dot}
              key={t}
              style={offset(t, frames)}
              aria-label={text}
              title={text}
              onClick={() => choose(keys.find((k) => k.frame === t))}
            />
          )
        })}
      </div>
    </div>
  )
}

function KeyEditor({
  controller: c,
  item,
  field,
  point,
}: Props & { item: Item; field: Field; point?: Key | undefined }) {
  const m = c.motion
  const [to, setTo] = useState('')
  const value = valueAt(item, field)
  const [numbers, setNumbers] = useState((typeof value === 'number' ? [value] : value).map(String))
  const apply = keyEdit(c, item, field, point, { numbers, to })
  return (
    <div className={style.editor}>
      <div className={style.row}>
        {numbers.map((n, i) => {
          const axis = ['X', 'Y', 'Z'][i]
          return (
            <label key={axis}>
              {field === 'fov' ? '°' : axis}{' '}
              <input
                type="number"
                step="any"
                aria-label={'关键帧' + labels[field] + (field === 'fov' ? '' : axis)}
                value={n}
                onChange={(e) => setNumbers(numbers.map((x, j) => (i === j ? e.target.value : x)))}
              />
            </label>
          )
        })}
        <button type="button" className={style.apply} disabled={item.locked} onClick={() => apply('set')}>
          {point ? '更新关键帧' : '添加关键帧'}
        </button>
      </div>
      {point && (
        <div className={style.row}>
          <label>
            目标帧{' '}
            <input type="number" min={0} max={m.frames} value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <button type="button" disabled={!to || item.locked} onClick={() => apply('move')}>
            移动帧
          </button>
          <button type="button" disabled={!to || item.locked} onClick={() => apply('copy')}>
            复制帧
          </button>
          <button type="button" disabled={item.locked} onClick={() => apply('delete')}>
            删除关键帧
          </button>
        </div>
      )}
    </div>
  )
}

function TrackValues({ controller: c, item, field }: Props & { item: Item; field: Field }) {
  const id = itemKey(item)
  const base = c.motion.base
  if (!base.timeline?.keys.some((k) => k.target === id && k.field === field)) return null
  const original = sceneItems(base).find((i) => itemKey(i) === id)!
  function format(source: Item) {
    const value = valueAt(source, field)
    return (typeof value === 'number' ? [value] : value).map((n) => Number(n.toFixed(5))).join(' / ')
  }
  return (
    <div className={style.readout}>
      <span>基础值 {format(original)}</span>
      <strong>当前采样 {format(item)}</strong>
    </div>
  )
}

export function MotionPanel({ controller: c }: Props) {
  const { project: p, motion: m } = c
  const [selected, setSelected] = useState<Field>('position')
  const items = sceneItems(p)
  const item = items.find((i) => itemKey(i) === c.actions.selection[0]) ?? items[0]!
  const fields = channels(item)
  const field = fields.find((f) => f === selected) ?? 'position'
  const point = (p.timeline ?? defaultTimeline).keys.find(
    (k) => k.frame === m.frame && k.target === itemKey(item) && k.field === field,
  )
  return (
    <section className={style.panel} data-testid="motion-panel" aria-label="分镜时间轴">
      <div className={style.title}>
        <strong>分镜时间轴</strong>
        <Duration controller={c} />
      </div>
      <Transport controller={c} />
      <div className={style.tracks}>
        {items.map((i) => (
          <Track
            key={itemKey(i)}
            controller={c}
            item={i}
            active={i === item}
            choose={(k) => {
              m.pause()
              if ('fov' in i) c.actions.selectCamera(i.id)
              else c.actions.selectObject(i.id)
              if (k) {
                m.seek(k.frame)
                setSelected(k.field)
                m.setEasing(k.easing)
              }
            }}
          />
        ))}
      </div>
      <ChannelOptions controller={c} item={item} field={field} onField={setSelected} point={point} />
      <TrackValues controller={c} item={item} field={field} />
      {!m.playing && (
        <KeyEditor
          key={JSON.stringify([itemKey(item), field, m.frame, valueAt(item, field)])}
          controller={c}
          item={item}
          field={field}
          point={point}
        />
      )}
      <small>{m.auto ? '自动记录当前帧有变化的属性。' : '手动更新关键帧。速度控制到达该帧的过程。'}</small>
    </section>
  )
}

function keyEdit(
  c: DirectorLabController,
  item: Item,
  field: Field,
  point: Key | undefined,
  { numbers, to }: { numbers: string[]; to: string },
) {
  const m = c.motion
  return (action: 'set' | 'move' | 'copy' | 'delete') => {
    m.pause()
    const position = Number(to)
    c.actions.editTimeline((p) => {
      if (action === 'set') {
        const v = keyNumbers(numbers, field)
        return editKey(
          p,
          {
            target: itemKey(item),
            field,
            value: field === 'fov' ? v[0]! : (v as Vec3),
            frame: m.frame,
            easing: point?.easing ?? m.easing,
          },
          action,
        )
      }
      if (!point) return p
      const next = editKey(p, point, action, position)
      if (action !== 'delete') m.seek(position)
      return next
    })
  }
}
function keyNumbers(numbers: string[], field: Field) {
  if (numbers.some((n) => !n || !Number.isFinite(Number(n)))) throw new Error('请输入有效的关键帧数值')
  const v = numbers.map(Number)
  if (field === 'scale' && v.some((n) => n <= 0)) throw new Error('缩放必须大于零')
  if (field === 'fov' && (v[0]! < 10 || v[0]! > 120)) throw new Error('视野角度须在 10 到 120 之间')
  return v
}

function ChannelOptions({
  controller: c,
  item,
  field,
  onField,
  point,
}: Props & { item: Item; field: Field; onField: (f: Field) => void; point: Key | undefined }) {
  const m = c.motion
  const fields = channels(item)
  return (
    <div className={style.row}>
      <strong className={style.current}>
        {item.name} <span>第 {m.frame} 帧</span>
      </strong>
      <label>
        属性{' '}
        <select value={field} onChange={(e) => onField(fields[e.target.selectedIndex]!)}>
          {fields.map((f) => (
            <option key={f} value={f}>
              {labels[f]}
            </option>
          ))}
        </select>
      </label>
      <label>
        速度{' '}
        <select
          value={point?.easing ?? m.easing}
          onChange={(e) => {
            const easing = curves[e.target.selectedIndex]!
            m.setEasing(easing)
            if (point) c.actions.editTimeline((base) => editKey(base, { ...point, easing }, 'set'))
          }}
        >
          {curves.map((v, i) => (
            <option key={v} value={v}>
              {speeds[i]}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function offset(t: number, frames: number) {
  return { left: (t / frames) * 100 + '%' }
}
