'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import {
  createDeliveryDownloads,
  getDeliveryArchive,
  listDeliveryArchives,
  retryDeliveryArchive,
} from './delivery-client.ts'
import {
  archiveSummaryOf,
  shortDigest,
  type DeliveryArchiveSummaryView,
  type DeliveryArchiveView,
  type DeliveryGrantView,
  type DeliveryItemView,
} from './delivery-model.ts'

type DeliveryNotice = { tone: 'success' | 'error' | 'info'; text: string }

function useDeliveryStore(projectId: string, basePath: string | undefined) {
  const downloads = useRef<ReturnType<typeof createDeliveryDownloads> | undefined>(undefined)
  const sequence = useRef(0)
  const [archives, setArchives] = useState<DeliveryArchiveSummaryView[]>([])
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<DeliveryNotice | undefined>(undefined)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [detailView, setDetailView] = useState<DeliveryArchiveView | undefined>(undefined)
  const [grants, setGrants] = useState<Record<string, DeliveryGrantView>>({})
  const [busyKey, setBusyKey] = useState<string | undefined>(undefined)

  useLayoutEffect(() => {
    const token = ++sequence.current
    setBusyKey(undefined)
    setArchives([])
    setSelectedId(undefined)
    setDetailView(undefined)
    setGrants({})
    setNotice(undefined)
    if (!basePath) {
      downloads.current = undefined
      return
    }
    const controller = new AbortController()
    downloads.current = createDeliveryDownloads(basePath, controller.signal)
    setLoading(true)
    void listDeliveryArchives(basePath).then((result) => {
      if (controller.signal.aborted || sequence.current !== token) return
      setLoading(false)
      if (!result.ok) {
        setNotice({ tone: 'error', text: result.message })
        return
      }
      setArchives(sortArchives(result.data))
    })
    return () => controller.abort()
  }, [basePath, projectId])

  return {
    downloads,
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
  if (archive.status === 'partial_failure') {
    return { tone: 'error', text: '仍有文件上传失败。已保留成功项，请仅补传失败项。' }
  }
  if (archive.status !== 'complete' || !archive.manifestSha256) {
    return { tone: 'info', text: '归档尚未确认，请稍后重新查看清单。' }
  }
  if (reused) return { tone: 'info', text: '归档标识已存在，复用同一归档，未重复上传或覆盖清单。' }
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
    const request = store.sequence.current
    const result = await retryDeliveryArchive(basePath, store.detailView.id)
    if (request !== store.sequence.current) return
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setDetailView(result.data.archive)
    store.setArchives((current) => upsertArchive(current, result.data.archive))
    store.downloads.current?.clearGrants()
    store.setGrants({})
    const { archive } = result.data
    if (archive.status !== 'complete' || !archive.manifestSha256) {
      store.setNotice(creationNotice(archive, false))
      return
    }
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

function useDownloadItem(store: DeliveryStore) {
  return async function downloadItem(archive: DeliveryArchiveView, item: DeliveryItemView) {
    const downloads = store.downloads.current
    if (!downloads || store.busyKey !== undefined) return
    store.setBusyKey(`download:${item.id}`)
    store.setNotice(undefined)
    const acquired = await downloads.downloadItem(archive.id, item)
    if (downloads !== store.downloads.current) return
    store.setBusyKey(undefined)
    if (!acquired.ok) {
      store.setNotice({ tone: 'error', text: acquired.message })
      return
    }
    store.setGrants((current) => ({ ...current, [item.id]: acquired.grant }))
    store.setNotice(grantNotice(acquired.outcome, acquired.grant))
  }
}

function useDownloadManifest(store: DeliveryStore) {
  return async function downloadManifest(archive: DeliveryArchiveView) {
    const downloads = store.downloads.current
    if (!downloads || store.busyKey !== undefined) return
    store.setBusyKey('manifest')
    store.setNotice(undefined)
    const result = await downloads.downloadManifest(archive)
    if (downloads !== store.downloads.current) return
    store.setBusyKey(undefined)
    if (!result.ok) {
      store.setNotice({ tone: 'error', text: result.message })
      return
    }
    store.setNotice({
      tone: 'success',
      text: `清单摘要一致，已由浏览器显式下载（${shortDigest(result.data.manifestSha256)}）。`,
    })
  }
}

export function useDeliveryArchives(projectId: string, basePath: string | undefined) {
  const store = useDeliveryStore(projectId, basePath)
  const openArchive = useOpenArchive(basePath, store)
  const onCreated = useCreatedArchive(store)
  const retryArchive = useRetryArchive(basePath, store)
  const downloadItem = useDownloadItem(store)
  const downloadManifest = useDownloadManifest(store)
  return { ...store, openArchive, onCreated, retryArchive, downloadItem, downloadManifest }
}

export type DeliveryPanelState = ReturnType<typeof useDeliveryArchives>
