import {
  VIDEO_REFERENCE_ROLE_LABELS,
  type VideoAsset,
  type VideoModelPolicy,
  type VideoReferenceDraft,
  type VideoReferenceRole,
} from '../../../../../../lib/video-generation-types.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import shared from './video.module.css'
import styles from './video-model.module.css'

function media(asset: VideoAsset) {
  return asset.contentType.split('/', 1)[0]?.trim().toLowerCase()
}

function roleFor(asset: VideoAsset, roles: readonly VideoReferenceRole[]): VideoReferenceRole | undefined {
  const kind = media(asset)
  if (kind === 'video' && roles.includes('video_reference')) return 'video_reference'
  if (kind === 'audio' && roles.includes('audio_reference')) return 'audio_reference'
  if (kind !== 'image' && kind !== 'audio' && kind !== 'video') return
  return roles.includes('reference') ? 'reference' : undefined
}

export function ProjectReferences({
  assets,
  policy,
  references,
  disabled,
  onAdd,
}: {
  assets: readonly VideoAsset[]
  policy: VideoModelPolicy
  references: readonly VideoReferenceDraft[]
  disabled: boolean
  onAdd: VideoWorkspaceController['addReference']
}) {
  const active = assets.filter((asset) => asset.status === 'active')
  const choices = active.flatMap((asset) => {
    const role = roleFor(asset, policy.roles)
    return role ? [{ asset, role }] : []
  })
  const selected = references.map((ref) => active.find((asset) => asset.id === ref.assetId))
  const kinds = selected.map((asset) => asset && media(asset))
  const count = (kind: string) => kinds.filter((item) => item === kind).length
  const frames = references.some((ref) => ref.role === 'first_frame' || ref.role === 'last_frame')
  return (
    <>
      {choices.length > 0 && (
        <select
          aria-label="从项目素材添加"
          className={styles.select}
          value=""
          disabled={disabled || Boolean(policy.resolutions && frames)}
          onChange={(event) => {
            const choice = choices.find((item) => item.asset.id === event.target.value)
            if (choice) onAdd({ assetId: choice.asset.id, role: choice.role })
          }}
        >
          <option value="" disabled>
            从项目素材添加
          </option>
          {choices.map(({ asset, role }) => (
            <option key={asset.id} value={asset.id}>
              {VIDEO_REFERENCE_ROLE_LABELS[role]} · {asset.name} · v{asset.versionNumber}
            </option>
          ))}
        </select>
      )}
      {selected.some(Boolean) && (
        <span className={shared.metaText} role="status">
          图片 {count('image')} · 视频 {count('video')} · 音频 {count('audio')}
        </span>
      )}
    </>
  )
}
