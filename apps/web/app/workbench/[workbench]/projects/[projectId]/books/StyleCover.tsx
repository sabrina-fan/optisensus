'use client'

import { useEffect, useRef, useState } from 'react'
import { bundleClient, type BundleSummary } from '../../../../../../lib/bundles.ts'
import { readMedia } from '../../../../gallery/cy-assets.ts'
import type {
  CreationCatalog,
  CreationExportMeta,
} from '../../../../../../lib/book-studio-creation-client.ts'
import type { StudioBookDetail, StudioExport } from '../../../../../../lib/book-studio-client.ts'
import styles from './book-studio.module.css'

type Style = CreationCatalog['styles'][number]
type Film = StudioExport & { creation?: CreationExportMeta }
type Covers = Map<string, BundleSummary | null>

function shared(row: BundleSummary) {
  return row.visibility === 'shared' && row.source === 'cy' && row.kind === 'cy-style'
}

function indexCovers(items: BundleSummary[]) {
  const rows: Covers = new Map()
  for (const item of items) {
    if (shared(item)) rows.set(item.key, rows.has(item.key) ? null : item)
  }
  return rows
}

export function useCovers(workspaceId: string, catalog: CreationCatalog) {
  const [rows, setRows] = useState<Covers>()
  const needed = catalog.styles.some((s) => !/^(?:STY|BOOK|CY)-/u.test(s.id))
  useEffect(() => {
    if (!needed) return
    let live = true
    void bundleClient(workspaceId, 'cy')
      .list()
      .then(({ items }) => {
        if (live) setRows(indexCovers(items))
      })
      .catch(() => {
        if (live) setRows(new Map())
      })
    return () => {
      live = false
    }
  }, [workspaceId, needed])
  return rows
}

export function bookFilms(book: StudioBookDetail) {
  const films = new Map<string, Film>()
  for (const draft of book.drafts) {
    for (const film of draft.exports as Film[]) {
      const id = film.creation?.styleId
      if (!id || !film.playbackUrl) continue
      const previous = films.get(id)
      if (!previous || previous.created < film.created) films.set(id, film)
    }
  }
  return films
}

async function loadCover(workspaceId: string, row: BundleSummary, style: Style) {
  const item = await bundleClient(workspaceId, 'cy').detail(row.id)
  if (
    !shared(item) ||
    item.key !== style.id ||
    item.title !== style.name ||
    item.version !== row.version ||
    item.payload.kind !== 'style' ||
    item.payload.library !== style.library
  )
    throw new Error('风格已变化')
  const poster = item.media.find((m) => m.key === 'poster')
  if (!poster || !['image/jpeg', 'image/webp', 'image/png'].includes(poster.contentType)) return null
  return readMedia(workspaceId, item, 'poster')
}

type Props = { workspaceId: string; style: Style; row: BundleSummary }

export function StyleCover({ workspaceId, style, row }: Props) {
  const ref = useRef<HTMLSpanElement>(null)
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    let live = true
    let src = ''
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      void loadCover(workspaceId, row, style)
        .then((blob) => {
          if (!live) return
          if (!blob) return setUrl(null)
          src = URL.createObjectURL(blob)
          setUrl(src)
        })
        .catch(() => {
          if (live) setUrl(null)
        })
    })
    if (ref.current) observer.observe(ref.current)
    return () => {
      live = false
      observer.disconnect()
      if (src) URL.revokeObjectURL(src)
    }
  }, [workspaceId, row, style])
  return (
    <span ref={ref} className={styles.styleCover}>
      {url ? (
        <>
          <img src={url} alt={style.id + ' 封面'} onError={() => setUrl(null)} />
          <small>图鉴封面 · v{row.version}</small>
        </>
      ) : (
        <small>{url === null ? '封面不可用' : '读取封面…'}</small>
      )}
    </span>
  )
}

export function StyleFilm({ film, style }: { film: Film; style: Style }) {
  const [failed, setFailed] = useState(false)
  if (
    !film.playbackUrl ||
    film.creation?.styleName !== style.name ||
    film.creation.layoutName !== style.layoutName
  )
    return null
  return (
    <div className={styles.styleFilm}>
      {failed ? (
        <small>成片预览不可用，请刷新</small>
      ) : (
        <video
          controls
          playsInline
          preload="none"
          aria-label={style.id + ' 本书成片'}
          src={film.playbackUrl}
          onError={() => setFailed(true)}
        />
      )}
      <small>本书成片 · 稿件 v{film.revision}</small>
    </div>
  )
}
