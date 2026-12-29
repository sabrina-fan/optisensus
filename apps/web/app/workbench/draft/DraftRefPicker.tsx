'use client'

import styles from './Draft.module.css'
import parts from '../CatalogParts.module.css'
import type { DraftAssetOption } from '../../../lib/draft-model.ts'

function DraftRefOptionRow({
  assetId,
  label,
  testId,
  checked,
  disabled,
  onToggle,
  extra,
}: {
  assetId: string
  label: string
  testId: string
  checked: boolean
  disabled: boolean
  onToggle: (assetId: string) => void
  extra?: boolean
}) {
  return (
    <li>
      <label className={styles.refOption}>
        <input
          type="checkbox"
          data-testid={testId}
          data-asset-id={assetId}
          data-extra={extra ? 'true' : undefined}
          checked={checked}
          disabled={disabled}
          onChange={() => onToggle(assetId)}
        />
        <span>{label}</span>
      </label>
    </li>
  )
}

export function DraftRefPicker({
  assets,
  selected,
  testId,
  disabled,
  onToggle,
}: {
  assets: readonly DraftAssetOption[]
  selected: readonly string[]
  testId: string
  disabled: boolean
  onToggle: (assetId: string) => void
}) {
  const knownIds = new Set(assets.map((asset) => asset.assetId))
  const extraIds = selected.filter((assetId) => !knownIds.has(assetId))
  return (
    <fieldset className={styles.refPicker} data-testid={`${testId}-picker`}>
      <legend>引用素材</legend>
      {assets.length > 0 ? <p className={parts.hint}>离线新增的引用需在恢复后补登。</p> : null}
      {assets.length === 0 && extraIds.length === 0 ? (
        <p className={styles.empty} data-testid={`${testId}-empty`}>
          当前项目暂无可引用素材。
        </p>
      ) : (
        <ul className={styles.refOptionList}>
          {assets.map((asset) => (
            <DraftRefOptionRow
              key={asset.assetId}
              assetId={asset.assetId}
              label={asset.name}
              testId={testId}
              checked={selected.includes(asset.assetId)}
              disabled={disabled}
              onToggle={onToggle}
            />
          ))}
          {extraIds.map((assetId) => (
            <DraftRefOptionRow
              key={assetId}
              assetId={assetId}
              label={`${assetId}（不在当前项目素材列表或已不可用）`}
              testId={testId}
              checked
              disabled={disabled}
              onToggle={onToggle}
              extra
            />
          ))}
        </ul>
      )}
    </fieldset>
  )
}
