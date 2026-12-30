import { useEffect, useState } from 'react'
import { AssetPicker, ProjectMedia } from '../../../../AssetPicker.tsx'
import { useWorkbenchSession } from '../../../../WorkbenchSessionProvider.tsx'
import { preview, identity } from '../../../../../../lib/business-api/shared.ts'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'
import type { PickedAsset } from '../../../../../../lib/asset-picker.ts'

type Props = { workspaceId: string; projectId: string; canWrite: boolean; disabled: boolean }
function reference(asset: PreviewAssetSummary): PickedAsset[] {
  const record = identity.asRecord(asset)
  const version = asset.currentVersion
  if (!version || record?.purpose !== 'reference' || record.status !== 'active') return []
  const kind = version.contentType.split('/')[0]
  if (kind !== 'image' && kind !== 'video') return []
  return [
    {
      kind,
      name: asset.name,
      contentType: version.contentType,
      currentVersion: version,
      version: version.versionId,
      assetId: asset.id,
    },
  ]
}

export function AssetPickerReferences({ target }: { target: Omit<Props, 'disabled'> & { busy: boolean } }) {
  const { workspaceId, projectId, canWrite, busy: disabled } = target
  const props = { workspaceId, projectId, canWrite, disabled }
  const session = useWorkbenchSession()
  if (!session?.user || session.access !== 'active') return null
  return (
    <ProjectReferences
      key={[session.user.accountKey, props.workspaceId, props.projectId].join('/')}
      {...props}
    />
  )
}
function useReferences(workspaceId: string, projectId: string) {
  const [items, set] = useState<PickedAsset[]>([])
  const [error, report] = useState('')
  const [revision, reload] = useState(0)
  const [active, select] = useState('')
  useEffect(() => {
    let current = true
    const base = preview.previewBasePath(workspaceId, 'jm', projectId)
    void preview.fetchPreviewAssets(base).then(
      (assets) => {
        if (current) {
          set(assets.flatMap(reference))
          report('')
        }
      },
      () => {
        if (current) report('项目参考加载失败')
      },
    )
    return () => {
      current = false
    }
  }, [workspaceId, projectId, revision])
  return { items, set, error, reload, active, select }
}
function ProjectReferences({ workspaceId, projectId, canWrite, disabled }: Props) {
  const { items, set, error, reload, active, select } = useReferences(workspaceId, projectId)
  const selected = items.find((item) => item.assetId === active)
  return (
    <section aria-label="项目参考">
      <strong>项目参考</strong>
      <p>仅供查看，不能用于人物或视频生成。生成参考须在下方单独授权。</p>
      {canWrite && (
        <AssetPicker
          workspaceId={workspaceId}
          projectId={projectId}
          workbench="jm"
          canWrite
          disabled={disabled}
          onPick={(asset) => {
            set((list) => [asset, ...list.filter((item) => item.assetId !== asset.assetId)])
            select(asset.assetId)
            reload((n) => n + 1)
          }}
        />
      )}
      {error && (
        <button type="button" onClick={() => reload((n) => n + 1)}>
          {error}，重试
        </button>
      )}
      {items.length > 0 && (
        <select aria-label="查看项目参考" value={active} onChange={(event) => select(event.target.value)}>
          <option value="">选择项目参考</option>
          {items.map((item) => (
            <option key={item.assetId} value={item.assetId}>
              {item.name} · {item.version}
            </option>
          ))}
        </select>
      )}
      {selected && (
        <ProjectMedia {...selected} workbench="jm" projectId={projectId} workspaceId={workspaceId} />
      )}
    </section>
  )
}
