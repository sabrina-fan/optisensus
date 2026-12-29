import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { fetchVideoAssets } from '../../../../../../lib/video-generation-client.ts'
import type { VideoAsset } from '../../../../../../lib/video-generation-types.ts'
import styles from './popost.module.css'

type AssetFieldProps = {
  kind: 'visual' | 'audio'
  disabled: boolean
  testId: string
  value: string
  onChange: (value: string) => void
}
type Scope = { workspaceId: string; projectId: string }
const visualTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/bmp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
])
function useProjectCatalog(scope: Scope) {
  const [assets, setAssets] = useState<VideoAsset[]>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const request = useRef(0)
  const loadingRef = useRef(false)
  useEffect(() => {
    request.current += 1
    loadingRef.current = false
    setAssets(undefined)
    setError('')
    setLoading(false)
    return () => {
      request.current += 1
      loadingRef.current = false
    }
  }, [scope.projectId, scope.workspaceId])
  const load = useCallback(async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    const token = ++request.current
    setError('')
    setLoading(true)
    try {
      const rows = await fetchVideoAssets(scope.workspaceId, scope.projectId)
      if (request.current !== token) return
      setAssets(rows.filter((item) => item.status === 'active'))
    } catch {
      if (request.current === token) setError('项目素材加载失败，请重试。')
    } finally {
      if (request.current === token) {
        loadingRef.current = false
        setLoading(false)
      }
    }
  }, [scope.projectId, scope.workspaceId])
  return { assets, load, error, loading }
}
type Catalog = ReturnType<typeof useProjectCatalog>
const AssetContext = createContext<{
  assets: VideoAsset[] | undefined
  open: (field: AssetFieldProps) => void
} | null>(null)
function AssetList({
  catalog,
  field,
  close,
}: {
  catalog: Catalog
  field: AssetFieldProps
  close: () => void
}) {
  const options = catalog.assets?.filter((item) =>
    field.kind === 'audio' ? item.contentType.startsWith('audio/') : visualTypes.has(item.contentType),
  )
  if (catalog.error) return <p role="alert">{catalog.error}</p>
  if (catalog.loading) return <p role="status">正在读取项目素材…</p>
  if (!options?.length) return <p>项目中暂无匹配素材，可刷新列表或指定版本。</p>
  return (
    <div className={styles.assetRows}>
      {options.map((asset) => (
        <button
          type="button"
          key={asset.id}
          aria-pressed={field.value === asset.versionId}
          onClick={() => {
            field.onChange(asset.versionId)
            close()
          }}
        >
          <strong>{asset.fileName}</strong>
          <span>
            {asset.name} · v{asset.versionNumber}
          </span>
        </button>
      ))}
    </div>
  )
}
export function SceneAssets({ scope, children }: { scope: Scope; children: ReactNode }) {
  const catalog = useProjectCatalog(scope)
  const dialog = useRef<HTMLDialogElement>(null)
  const [field, setField] = useState<AssetFieldProps>()
  const { assets, load } = catalog
  const picker = useMemo(
    () => ({
      assets,
      open(next: AssetFieldProps) {
        setField(next)
        dialog.current?.showModal()
        if (!assets) void load()
      },
    }),
    [assets, load],
  )
  function close() {
    dialog.current?.close()
  }
  return (
    <AssetContext.Provider value={picker}>
      {children}
      <dialog
        className={styles.importDialog}
        ref={dialog}
        onClose={() => setField(undefined)}
        aria-labelledby="project-media-title"
      >
        <div className={styles.panelHead}>
          <h2 id="project-media-title">{field?.kind === 'audio' ? '选择配音' : '选择画面'}</h2>
          <button
            type="button"
            className={styles.smallButton}
            disabled={catalog.loading}
            onClick={() => void catalog.load()}
          >
            刷新列表
          </button>
          <button type="button" className={styles.smallButton} onClick={close}>
            关闭
          </button>
        </div>
        {field && <AssetList field={field} catalog={catalog} close={close} />}
      </dialog>
    </AssetContext.Provider>
  )
}
export function SceneAssetField(props: AssetFieldProps) {
  const catalog = useContext(AssetContext)
  const asset = catalog?.assets?.find((item) => item.versionId === props.value)
  const label = props.kind === 'audio' ? '配音' : '画面'
  const text = asset?.fileName || (props.value ? label + '已绑定' : '选择' + label)
  return (
    <div className={styles.assetField}>
      <button
        type="button"
        className={styles.smallButton}
        aria-label={props.value ? '更换' + label + ' · ' + text : text}
        onClick={() => catalog?.open(props)}
        disabled={props.disabled}
      >
        {text}
      </button>
      {props.value && (
        <button
          type="button"
          className={styles.smallButton}
          disabled={props.disabled}
          aria-label={'移除' + label}
          onClick={() => props.onChange('')}
        >
          ×
        </button>
      )}
      <label className={styles.field}>
        <input
          aria-label={label + '版本 ID（高级）'}
          data-testid={props.testId}
          disabled={props.disabled}
          placeholder="高级 · 指定版本 ID"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
        />
      </label>
    </div>
  )
}
