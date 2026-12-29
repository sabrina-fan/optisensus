import type { BundleResource } from '../../../../../../lib/bundles.ts'
import { caption, imageURL, locked, tourInfo, type PresetClient, type PresetEditor } from './jm-presets.ts'
import type { usePreview } from './use-jm-presets.ts'
import { SegmentChoice } from './PresetSegmentChoice.tsx'
import styles from './jm-presets.module.css'
type PreviewProps = {
  editor: PresetEditor
  row: BundleResource
  client: PresetClient
  view: ReturnType<typeof usePreview>
}
function TourDescription({ editor, row }: PreviewProps) {
  const info = tourInfo(editor, row.key)
  if (!info) return <p>当前目录暂无对应区域。</p>
  const { destination, look } = info
  const { tour } = editor
  return (
    <details>
      <summary>风格、环境声与搭配</summary>
      <p>{look.description}</p>
      <p>{destination.description}</p>
      <p>{[...new Set([destination.ambience, destination.sound])].join(' · ')}</p>
      <p>可选服装　{destination.outfits.map((k) => tour.catalog?.outfits[k]).join('、')}</p>
    </details>
  )
}
function SceneDetails({ row }: { row: BundleResource }) {
  const fields = {
    posture: '姿态',
    spatial_rules: '空间',
    lighting: '光线',
    natural_detail: '自然变化',
    ambience: '环境声',
    exterior_label: '车外环境',
  }
  if (row.kind !== 'jm-scene') return null
  return (
    <details>
      <summary>查看场景细节</summary>
      {Object.entries(fields).map(([key, title]) => {
        const value = row.payload[key]
        return typeof value === 'string' ? (
          <p key={key}>
            {title}　{value}
          </p>
        ) : null
      })}
    </details>
  )
}
function Description(props: PreviewProps) {
  const { row, editor, client } = props
  const data = row.payload
  const label = caption(editor, row)
  return (
    <div className={styles.info}>
      <img src={imageURL(client, row)} alt={label} />
      <div>
        <strong>{label}</strong>
        {row.visibility === 'shared' && <> · v{row.version}</>}
        {row.kind === 'jm-tour' ? (
          <TourDescription {...props} />
        ) : (
          <>
            <p>{[data.category, data.tags].filter((x) => typeof x === 'string').join(' · ')}</p>
            {typeof data.description === 'string' && (
              <details>
                <summary>查看描述</summary>
                <p>{data.description}</p>
              </details>
            )}
            <SceneDetails row={row} />
          </>
        )}
      </div>
    </div>
  )
}

export function PresetPreview(props: PreviewProps) {
  const { editor, row, view } = props
  const global = editor.form.kind === 'narration' || row.kind === 'jm-tour' || row.kind === 'jm-wardrobe'
  return (
    <section className={styles.selection}>
      <Description {...props} />
      {row.visibility === 'shared' && (
        <>
          {global && (
            <button
              type="button"
              className={styles.apply}
              disabled={view.busy || locked(editor)}
              onClick={() => void view.read(row, true)}
            >
              选用并留存此版本
            </button>
          )}
          <SegmentChoice
            busy={view.busy}
            editor={editor}
            row={row}
            apply={(index) => void view.read(row, index)}
          />
          <small>留存至我的资料，人物与音色保持不变。</small>
        </>
      )}
    </section>
  )
}
