'use client'
import { useMemo, useState } from 'react'
import { itemKey, sceneItems, type Item, type Operation } from './object-actions.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import type { Vec3 } from './model.ts'
import styles from './DirectorLab.module.css'
import css from './Objects.module.css'

type Props = { controller: DirectorLabController }
const commands = [
  ['copy', '复制所选'],
  ['delete', '删除所选'],
  ['group', '编组'],
  ['ungroup', '解组'],
  ['show', '显示所选'],
  ['hide', '隐藏所选'],
  ['lock', '锁定所选'],
  ['unlock', '解锁所选'],
] as const

function Controls({ items, apply }: { items: Item[]; apply: (operation: Operation) => void }) {
  const single = items.length === 1 ? items[0] : undefined
  const editable = items.filter((item) => !item.locked)
  return (
    <>
      <strong>已选 {items.length} 项</strong>
      {items.length > editable.length && <small>锁定项仅可解锁</small>}
      {single && (
        <form
          key={itemKey(single) + single.name}
          className={css.rename}
          onSubmit={(event) => {
            event.preventDefault()
            const name = new FormData(event.currentTarget).get('name')
            if (typeof name === 'string') apply({ name })
          }}
        >
          <input
            name="name"
            required
            maxLength={200}
            aria-label="对象名称"
            defaultValue={single.name}
            disabled={single.locked}
          />
          <button className={styles.secondaryButton} disabled={single.locked}>
            重命名
          </button>
        </form>
      )}
      <div className={styles.buttonRow}>
        {commands.map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={styles.secondaryButton}
            disabled={key === 'unlock' ? items.length === editable.length : editable.length === 0}
            onClick={() => apply(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <Move apply={apply} disabled={!editable.length} />
    </>
  )
}

function Move({ apply, disabled }: { apply: (op: Operation) => void; disabled: boolean }) {
  const [delta, setDelta] = useState(['0', '0', '0'])
  return (
    <form
      className={css.move}
      onSubmit={(event) => {
        event.preventDefault()
        apply({ move: delta.map(Number) as Vec3 })
      }}
    >
      {['X', 'Y', 'Z'].map((axis, i) => (
        <label key={axis}>
          {axis}
          <input
            type="number"
            step="any"
            required
            aria-label={'平移 ' + axis}
            value={delta[i]}
            onChange={(event) => setDelta(delta.with(i, event.target.value))}
          />
        </label>
      ))}
      <button className={styles.secondaryButton} disabled={disabled}>
        移动所选
      </button>
    </form>
  )
}

function shortId(id: string) {
  return id.length > 22 ? id.slice(0, 12) + '…' : id
}

function Entry({ controller, item }: { item: Item } & Props) {
  const { project, actions } = controller
  const picked = actions.selection.includes(itemKey(item))
  const asset = 'assetId' in item ? project.assets.find((a) => a.id === item.assetId) : undefined
  const hidden = 'visible' in item ? !item.visible : item.markerHidden
  return (
    <li
      className={styles.objectRow}
      data-testid={'director-object-' + ('fov' in item ? 'camera-' : '') + item.id}
      data-asset-id={asset?.id}
    >
      <div className={css.entry}>
        <input
          type="checkbox"
          aria-label={'多选' + item.name}
          checked={picked}
          onChange={() => actions.pickItem(item, true)}
        />
        <button
          type="button"
          aria-pressed={picked}
          onClick={(event) => actions.pickItem(item, event.shiftKey || event.metaKey || event.ctrlKey)}
        >
          {item.name}
        </button>
      </div>
      <span className={styles.muted}>
        {item.locked && '锁定 · '}
        {hidden && ('visible' in item ? '已隐藏 · ' : '标记隐藏 · ')}
        {item.groupId && '组 ' + item.groupId.slice(0, 5) + ' · '}
        {shortId(item.id)} · {asset ? '素材 ' + asset.name + ' v' + asset.version : '机位'} · 位置 (
        {item.transform.position.map((value) => value.toFixed(2)).join(', ')})
      </span>
    </li>
  )
}

export function ObjectManager({ controller }: Props) {
  const [query, search] = useState('')
  const {
    project,
    actions: { selection },
  } = controller
  const items = useMemo(() => sceneItems(project), [project])
  const selected = useMemo(
    () => items.filter((item) => selection.includes(itemKey(item))),
    [items, selection],
  )
  const found = items.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <div className={css.manager} inert={controller.loading || controller.capturing}>
      <h4 className={styles.subTitle}>场景对象</h4>
      <input
        type="search"
        aria-label="搜索场景对象"
        placeholder="搜索人物、模型或机位"
        value={query}
        onChange={(event) => search(event.target.value)}
      />
      <Controls items={selected} apply={controller.actions.changeSelection} />
      <ul className={styles.objectList}>
        {found.map((item) => (
          <Entry key={itemKey(item)} item={item} controller={controller} />
        ))}
      </ul>
      {!found.length && <span>没有匹配的场景对象</span>}
    </div>
  )
}
