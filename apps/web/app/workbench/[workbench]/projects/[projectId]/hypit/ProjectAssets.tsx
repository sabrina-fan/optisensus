'use client'

import { useState } from 'react'
import { filterSourceChoices } from '../../../../../../lib/hypit.ts'
import styles from './studio.module.css'
import type { StudioController } from './use-studio.ts'

function AssetButton({
  active,
  disabled,
  title,
  detail,
  testId,
  onSelect,
}: {
  active: boolean
  disabled: boolean
  title: string
  detail: string
  testId: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      className={active ? styles.assetItemActive : styles.assetItem}
      aria-pressed={active}
      disabled={disabled}
      data-testid={testId}
      onClick={onSelect}
    >
      <strong>{title}</strong>
      <small>{detail}</small>
    </button>
  )
}

export function ProjectAssets({ state, disabled }: { state: StudioController; disabled: boolean }) {
  const [search, setSearch] = useState('')
  const choices = filterSourceChoices(state.items, search)
  return (
    <div className={styles.assets}>
      <div className={styles.assetsHead}>
        <strong>我的素材</strong>
        <span>
          项目视频 {state.items.assets.length} · 个人视频 {state.items.personalVideos.length}
        </span>
      </div>
      <input
        type="search"
        aria-label="搜索素材"
        placeholder="按名称或类型搜索视频"
        value={search}
        disabled={disabled}
        onChange={(event) => setSearch(event.target.value)}
      />
      {choices.project.length > 0 ? <p className={styles.assetGroup}>项目视频</p> : null}
      <div className={styles.assetList}>
        {choices.project.map((asset) => (
          <AssetButton
            key={asset.id}
            active={
              state.draft.source?.assetId === asset.id && state.draft.source.versionId === asset.versionId
            }
            disabled={disabled}
            title={asset.name}
            detail={`${asset.fileName} · v${asset.versionNumber}`}
            testId={'hypit-project-asset-' + asset.id}
            onSelect={() =>
              void state.requestSource({ kind: 'project', assetId: asset.id, versionId: asset.versionId })
            }
          />
        ))}
      </div>
      {choices.personal.length > 0 ? <p className={styles.assetGroup}>个人素材</p> : null}
      <div className={styles.assetList}>
        {choices.personal.map((entry) => (
          <AssetButton
            key={entry.id}
            active={false}
            disabled={disabled}
            title={entry.title}
            detail={entry.file?.fileName || '个人视频'}
            testId={'hypit-personal-asset-' + entry.id}
            onSelect={() => void state.requestSource({ kind: 'personal', entryId: entry.id })}
          />
        ))}
      </div>
      {choices.project.length === 0 && choices.personal.length === 0 ? (
        <p className={styles.emptyAsset}>没有匹配的视频素材。</p>
      ) : null}
    </div>
  )
}
