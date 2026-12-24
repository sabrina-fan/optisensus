'use client'

import { useEffect, useRef, useState } from 'react'
import {
  fetchDeliveryManifest,
  getDeliveryArchive,
  issueDeliveryGrant,
  listDeliveryArchives,
  renewDeliveryGrant,
  retryDeliveryArchive,
} from './delivery-client.ts'
import { triggerBrowserDownload, triggerJsonDownload } from './delivery-download.ts'
import {
  archiveSummaryOf,
  grantExpired,
  shortDigest,
  type DeliveryArchiveSummaryView,
  type DeliveryArchiveView,
  type DeliveryGrantView,
  type DeliveryItemView,
} from './delivery-model.ts'

type DeliveryNotice = { tone: 'success' | 'error' | 'info'; text: string }

type GrantAcquisition =
  | { ok: true; grant: DeliveryGrantView; outcome: 'active' | 'renewed' | 'issued' }
  | { ok: false; message: string }

function useDeliveryStore() {
  const sequence = useRef(0)
  const [archives, setArchives] = useState<DeliveryArchiveSummaryView[]>([])
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<DeliveryNotice | undefined>(undefined)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [detailView, setDetailView] = useState<DeliveryArchiveView | undefined>(undefined)
  const [grants, setGrants] = useState<Record<string, DeliveryGrantView>>({})
  const [busyKey, setBusyKey] = useState<string | undefined>(undefined)
  return {
    sequence,
    archives,
    setArchives,
    loading,
    setLoading,
    notice,
    setNotice,
    selectedId,
    setSelectedId,
    detailView,
    setDetailView,
    grants,
    setGrants,
    busyKey,
    setBusyKey,
  }
}

type DeliveryStore = ReturnType<typeof useDeliveryStore>

function sortArchives(list: readonly DeliveryArchiveSummaryView[]): DeliveryArchiveSummaryView[] {
  return [...list].sort(
    (left, right) =>
      right.archiveDate.localeCompare(left.archiveDate) ||
      right.createdAt.localeCompare(left.createdAt) ||
      right.id.localeCompare(left.id),
  )
}

function upsertArchive(
  list: readonly DeliveryArchiveSummaryView[],
  archive: DeliveryArchiveView,
): DeliveryArchiveSummaryView[] {
  const summary = archiveSummaryOf(archive)
  const rest = list.filter((entry) => entry.id !== summary.id)
  return sortArchives([...rest, summary])
}

function creationNotice(archive: DeliveryArchiveView, reused: boolean): DeliveryNotice {
  if (reused) return { tone: 'info', text: '归档标识已存在，复用同一归档，未重复上传或覆盖清单。' }
  if (archive.status === 'partial_failure') {
    return { tone: 'error', text: '部分文件上传失败，成功项已保留；可仅补传失败项，清单尚未生成。' }
  }
  return { tone: 'success', text: `归档完成，已生成 ${archive.archiveDate} 的清单与摘要，可按需显式下载。` }
}

function grantNotice(outcome: 'active' | 'renewed' | 'issued', grant: DeliveryGrantView): DeliveryNotice {
  if (outcome === 'renewed') {
    return {
      tone: 'info',
      text: `下载授权已过期，已续签同一归档资产（版本 ${shortDigest(grant.versionId)}），未重新生成作品。`,
    }
  }
  if (outcome === 'active') return { tone: 'info', text: '使用当前有效授权，由浏览器显式下载。' }
  return { tone: 'success', text: '已生成授权下载链接，由浏览器显式下载；不会写入本机目录。' }
}

async function acquireGrant(
  basePath: string,
  archiveId: string,
  itemId: string,
  cached: DeliveryGrantView | undefined,
): Promise<GrantAcquisition> {
  if (cached && !grantExpired(cached)) return { ok: true, grant: cached, outcome: 'active' }
  if (cached) {
    const renewed = await renewDeliveryGrant(basePath, archiveId, itemId, cached.grantId)
    return renewed.ok
      ? { ok: true, grant: renewed.data, outcome: 'renewed' }
      : { ok: false, message: renewed.message }
  }
  const issued = await issueDeliveryGrant(basePath, archiveId, itemId)
  return issued.ok
    ? { ok: true, grant: issued.data, outcome: 'issued' }
    : { ok: false, message: issued.message }
}

function useProjectArchiveReset(projectId: string, basePath: string | undefined, store: DeliveryStore) {
  useEffect(() => {
    const token = ++store.sequence.current
    store.setArchives([])
    store.setSelectedId(undefined)
    store.setDetailView(undefined)
    store.setGrants({})
    store.setNotice(undefined)
    if (!basePath) return
    store.setLoading(true)
    void listDeliveryArchives(basePath).then((result) => {
      if (store.sequence.current !== token) return
      store.setLoading(false)
      if (!result.ok) {
        store.setNotice({ tone: 'error', text: result.message })
        return
      }
      store.setArchives(sortArchives(result.data))
    })
  }, [basePath, projectId])
}

function useOpenArchive(basePath: string | undefined, store: DeliveryStore) {
  return async function openArchive(archiveId: string) {
    if (!basePath) return
    const request = store.sequence.current
    store.setBusyKey(`open:${archiveId}`)
    store.setNotice(undefined)
    const result = await getDeliveryArchive(basePath, archiveId)
    if (store.sequence.current !== request) return
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setSelectedId(archiveId)
    store.setDetailView(result.data.archive)
    store.setArchives((current) => upsertArchive(current, result.data.archive))
  }
}

function useCreatedArchive(store: DeliveryStore) {
  return function onCreated(archive: DeliveryArchiveView, reused: boolean) {
    store.setSelectedId(archive.id)
    store.setDetailView(archive)
    store.setArchives((current) => upsertArchive(current, archive))
    store.setNotice(creationNotice(archive, reused))
  }
}

function useRetryArchive(basePath: string | undefined, store: DeliveryStore) {
  return async function retryArchive() {
    if (!basePath || !store.detailView || store.busyKey !== undefined) return
    store.setBusyKey('retry')
    store.setNotice(undefined)
    const result = await retryDeliveryArchive(basePath, store.detailView.id)
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setDetailView(result.data.archive)
    store.setArchives((current) => upsertArchive(current, result.data.archive))
    store.setGrants({})
    const count = result.data.retriedItemKeys.length
    store.setNotice(
      count > 0
        ? {
            tone: 'success',
            text: `仅补传 ${count} 个未成功项，成功项未重复上传；清单摘要 ${shortDigest(result.data.archive.manifestSha256)}。`,
          }
        : { tone: 'info', text: '没有待补传项，归档与清单保持不变。' },
    )
  }
}

function useDownloadItem(basePath: string | undefined, store: DeliveryStore) {
  return async function downloadItem(archive: DeliveryArchiveView, item: DeliveryItemView) {
    if (!basePath || store.busyKey !== undefined) return
    store.setBusyKey(`download:${item.id}`)
    store.setNotice(undefined)
    const acquired = await acquireGrant(basePath, archive.id, item.id, store.grants[item.id])
    store.setBusyKey(undefined)
    if (!acquired.ok) {
      store.setNotice({ tone: 'error', text: acquired.message })
      return
    }
    store.setGrants((current) => ({ ...current, [item.id]: acquired.grant }))
    triggerBrowserDownload(acquired.grant.url, item.fileName)
    store.setNotice(grantNotice(acquired.outcome, acquired.grant))
  }
}

function useDownloadManifest(basePath: string | undefined, store: DeliveryStore) {
  return async function downloadManifest(archive: DeliveryArchiveView) {
    if (!basePath || store.busyKey !== undefined) return
    store.setBusyKey('manifest')
    store.setNotice(undefined)
    const result = await fetchDeliveryManifest(basePath, archive.id)
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    if (archive.manifestSha256 !== result.data.manifestSha256) {
      store.setNotice({ tone: 'error', text: '清单摘要校验不一致，已取消下载。' })
      return
    }
    triggerJsonDownload(`${archive.archiveDate}-manifest.json`, result.data.manifest)
    store.setNotice({
      tone: 'success',
      text: `清单摘要一致，已由浏览器显式下载（${shortDigest(result.data.manifestSha256)}）。`,
    })
  }
}

export function useDeliveryArchives(projectId: string, basePath: string | undefined) {
  const store = useDeliveryStore()
  useProjectArchiveReset(projectId, basePath, store)
  const openArchive = useOpenArchive(basePath, store)
  const onCreated = useCreatedArchive(store)
  const retryArchive = useRetryArchive(basePath, store)
  const downloadItem = useDownloadItem(basePath, store)
  const downloadManifest = useDownloadManifest(basePath, store)
  return { ...store, openArchive, onCreated, retryArchive, downloadItem, downloadManifest }
}

export type DeliveryPanelState = ReturnType<typeof useDeliveryArchives>
