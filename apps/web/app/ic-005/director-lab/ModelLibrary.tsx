'use client'
import { createContext, useContext, useRef, useState } from 'react'
import {
  deletePersonalEntry,
  listPersonalAssets,
  updatePersonalEntry,
} from '../../../lib/personal-assets-client.ts'
import { personalAssetsBasePath, type PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import { modelInputs, readModel, saveModel, attachModel } from './library-model.ts'
import { directorWriter } from './director-draft.ts'
import { errorMessage } from './capture.ts'
import { BundleClientError, bundleClient, type BundleResource } from '../../../lib/bundles.ts'
import { UE_BUNDLE_MODEL, UE_BUNDLE_MODEL_FILE, ueBundleModelOf } from '../../../lib/ue-bundle-model.ts'
import styles from './DirectorLab.module.css'

type Library = {
  workspaceId: string
  userId: string
  disabled: boolean
  insert: (request: ReturnType<typeof attachModel>) => Promise<void>
}
export const ModelContext = createContext<Library | null>(null)
type Action = () => Promise<void>
type Run = (action: Action, message: string) => void

async function sharedModels(scope: Library): Promise<BundleResource[]> {
  const client = bundleClient(scope.workspaceId, 'ic')
  let listing: Awaited<ReturnType<typeof client.list>>
  try {
    listing = await client.list()
  } catch (error) {
    if (error instanceof BundleClientError && error.status === 503) return []
    throw error
  }
  const candidates = listing.items.filter(
    (row) =>
      row.source === 'ic' &&
      row.kind === 'ic-model' &&
      row.visibility === 'shared' &&
      row.key === UE_BUNDLE_MODEL.key,
  )
  const rows = await Promise.all(candidates.map((row) => client.detail(row.id)))
  return rows.filter((row) => ueBundleModelOf(row) !== undefined)
}

function useLibrary(scope: Library) {
  const base = personalAssetsBasePath(scope.workspaceId)
  const [entries, setEntries] = useState<PersonalAssetEntryView[]>([])
  const [shared, setShared] = useState<BundleResource[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const [visible, setVisible] = useState(false)
  async function authorize() {
    if ((await directorWriter(scope.workspaceId)) !== scope.userId) {
      setEntries([])
      setShared([])
      throw new Error('账号或权限已变化，请重新打开画布')
    }
  }
  async function reload() {
    const [result, models] = await Promise.all([listPersonalAssets(base), sharedModels(scope)])
    if (!result.ok) throw new Error(result.message)
    await authorize()
    setEntries(result.data.entries.filter((e) => e.kind === 'model'))
    setShared(models)
    setVisible(true)
  }
  async function perform(action: Action, success: string) {
    if (active.current || scope.disabled) return
    active.current = true
    setBusy(true)
    setMessage('正在核对模型与权限…')
    try {
      await authorize()
      await action()
      await reload()
      setMessage(success)
    } catch (error) {
      setMessage(errorMessage(error) + ' · 请刷新我的模型后重试')
    } finally {
      setBusy(false)
      active.current = false
    }
  }
  const run: Run = (action, success) => void perform(action, success)
  return { base, entries, shared, run, message, visible, busy: busy || scope.disabled }
}

type RowProps = { entry: PersonalAssetEntryView; library: ReturnType<typeof useLibrary>; add: Action }
function ModelRow({ entry, library, add }: RowProps) {
  const { base, run, busy } = library
  const preview = entry.metadata?.thumbnail
  const [title, setTitle] = useState(entry.title)
  async function rename() {
    const result = await updatePersonalEntry(base, entry.id, { title })
    if (!result.ok) throw new Error(result.message)
  }
  async function remove() {
    const result = await deletePersonalEntry(base, entry.id)
    if (!result.ok) throw new Error(result.message)
  }
  return (
    <li className={styles.assetRow} data-testid="director-library-item">
      {typeof preview === 'string' && preview.startsWith('data:image/jpeg;base64,') && (
        <img width="72" height="72" src={preview} alt={entry.title} />
      )}
      <div>
        <strong>{entry.title}</strong> · v1 · {entry.file?.byteSize} 字节
        <div className={styles.buttonRow}>
          <button
            className={styles.secondaryButton}
            type="button"
            disabled={busy}
            onClick={() => run(add, '已添加项目副本')}
          >
            添加到工程
          </button>
          <input
            aria-label="模型名称"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={busy || !title.trim()}
            onClick={() => run(rename, '已重命名')}
          >
            重命名
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            disabled={busy}
            onClick={() => {
              if (window.confirm('删除我的素材中的模型？已添加的项目副本不受影响。'))
                run(remove, '已删除个人模型')
            }}
          >
            删除模型
          </button>
        </div>
      </div>
    </li>
  )
}

function SharedModelRow({
  row,
  workspaceId,
  busy,
  add,
}: {
  row: BundleResource
  workspaceId: string
  busy: boolean
  add: () => void
}) {
  return (
    <li className={styles.assetRow} data-testid="director-shared-model">
      <div>
        <strong>{UE_BUNDLE_MODEL.title}</strong> · {UE_BUNDLE_MODEL.author}
        <p className={styles.muted}>
          {UE_BUNDLE_MODEL.license} · {UE_BUNDLE_MODEL.bytes} 字节 · GLB
        </p>
        <p className={styles.muted}>{UE_BUNDLE_MODEL.usage}</p>
        <p className={styles.muted}>
          SHA-256 <span className={styles.mono}>{UE_BUNDLE_MODEL.sha256}</span>
        </p>
        <div className={styles.buttonRow}>
          <button className={styles.secondaryButton} type="button" disabled={busy} onClick={add}>
            添加到工程
          </button>
          <a
            className={styles.secondaryButton}
            href={bundleClient(workspaceId, 'ic').mediaURL(row.id, 'model')}
            download={UE_BUNDLE_MODEL_FILE}
          >
            受控原件
          </a>
        </div>
      </div>
    </li>
  )
}

function LibraryToggle({
  visible,
  busy,
  disabled,
  run,
}: {
  visible: boolean
  busy: boolean
  disabled: boolean
  run: Run
}) {
  return (
    <button
      type="button"
      className={styles.secondaryButton}
      data-testid="director-open-library"
      disabled={disabled}
      aria-disabled={busy}
      onClick={() => run(async () => {}, '已刷新我的模型')}
    >
      {visible ? '刷新我的模型' : '我的素材 · 三维模型'}
    </button>
  )
}

function LibraryPanel({ controller, scope }: { controller: DirectorLabController; scope: Library }) {
  const library = useLibrary(scope)
  const { base, run, busy, message, entries, shared, visible } = library
  async function add(entry: PersonalAssetEntryView) {
    await readModel(base, entry)
    await scope.insert(attachModel(controller.document, entry))
  }
  return (
    <section aria-label="我的三维模型">
      <div className={styles.buttonRow}>
        <LibraryToggle visible={visible} busy={busy} disabled={scope.disabled} run={run} />
        {controller.project.assets.map((asset) => {
          const mesh = controller.runtime[asset.id]?.mesh
          if (!mesh || !modelInputs.has(mesh) || asset.sourceRef || asset.source !== 'local') return null
          const saved = entries.some((e) => e.metadata?.digest === asset.sha256)
          return (
            <button
              type="button"
              key={asset.id}
              className={styles.secondaryButton}
              data-testid="director-save-model"
              disabled={busy || saved}
              onClick={() => run(() => saveModel(base, asset, mesh), '已保存至我的素材')}
            >
              {asset.name} · {saved ? '已保存至我的素材' : '保存至我的素材'}
            </button>
          )
        })}
      </div>
      {message && (
        <p role="status" data-testid="director-library-status">
          {message}
        </p>
      )}
      {visible && (
        <ul className={styles.assetList}>
          {shared.map((row) => (
            <SharedModelRow
              key={row.id}
              row={row}
              workspaceId={scope.workspaceId}
              busy={busy}
              add={() =>
                run(async () => {
                  controller.actions.addCharacter()
                }, '已添加到工程')
              }
            />
          ))}
          {entries.map((entry) => (
            <ModelRow key={entry.id} entry={entry} library={library} add={() => add(entry)} />
          ))}
          {shared.length === 0 && entries.length === 0 && <li>还没有保存的三维模型</li>}
        </ul>
      )}
    </section>
  )
}
export function ModelLibrary({ controller }: { controller: DirectorLabController }) {
  const scope = useContext(ModelContext)
  return scope ? <LibraryPanel controller={controller} scope={scope} /> : null
}
