'use client'

import { useEffect, useRef, useState } from 'react'
import { bundleClient, type BundleSummary } from '../../../../../../lib/bundles.ts'
import { readMedia } from '../../../../../../lib/cy-assets.ts'
import type {
  CreationCatalog,
  CreationExportMeta,
} from '../../../../../../lib/book-studio-creation-client.ts'
import type { StudioBookDetail, StudioExport } from '../../../../../../lib/book-studio-client.ts'
import creationStyles from './creation.module.css'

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
  const { styles: choices } = catalog
  const [snapshot, setSnapshot] = useState<{ workspaceId: string; choices: typeof choices; rows: Covers }>()
  useEffect(() => {
    if (!choices.some((s) => !/^(?:STY|BOOK|CY)-/u.test(s.id))) return
    let generation = 0
    function refresh() {
      const current = ++generation
      setSnapshot(undefined)
      if (document.hidden) return
      void bundleClient(workspaceId, 'cy')
        .list()
        .then(({ items }) => {
          if (current === generation) setSnapshot({ workspaceId, choices, rows: indexCovers(items) })
        })
        .catch(() => {
          if (current === generation) setSnapshot({ workspaceId, choices, rows: new Map() })
        })
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      generation++
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [workspaceId, choices])
  return snapshot?.workspaceId === workspaceId && snapshot.choices === choices ? snapshot.rows : undefined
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
    item.revision !== row.revision ||
    item.payload.kind !== 'style' ||
    item.payload.library !== style.library
  )
    throw new Error('风格已变化')
  const poster = item.media.find((m) => m.key === 'poster')
  if (!poster || !['image/jpeg', 'image/webp', 'image/png'].includes(poster.contentType)) return null
  return readMedia(workspaceId, item, 'poster')
}

type Props = { workspaceId: string; style: Style; row: BundleSummary }

function VisibleCover({ workspaceId, style, row }: Props) {
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    let active = true
    let src = ''
    void loadCover(workspaceId, row, style)
      .then((blob) => {
        if (!active) return
        if (!blob) return setUrl(null)
        src = URL.createObjectURL(blob)
        setUrl(src)
      })
      .catch(() => {
        if (active) setUrl(null)
      })
    return () => {
      active = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [workspaceId, row, style])
  if (!url) return <small>{url === null ? '封面不可用' : '读取封面…'}</small>
  return (
    <>
      <img
        src={url}
        alt={style.id + ' 封面'}
        onError={() => {
          URL.revokeObjectURL(url)
          setUrl(null)
        }}
      />
      <small>图鉴封面 · v{row.version}</small>
    </>
  )
}

export function StyleCover(props: Props) {
  const { workspaceId, row } = props
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries.at(-1)?.isIntersecting === true)
    })
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return (
    <span ref={ref} className={creationStyles.styleCover}>
      {visible && (
        <VisibleCover key={[workspaceId, row.id, row.version, row.revision].join(':')} {...props} />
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
    <div className={creationStyles.styleFilm}>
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
