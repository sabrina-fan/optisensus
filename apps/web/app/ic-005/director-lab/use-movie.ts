'use client'
import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { type Movie, type Format, renderMovie } from './movie.ts'
import { errorMessage } from './capture.ts'
import type { CaptureOptions } from './use-shot-tray.ts'
import { appendMovie } from './movie-document.ts'
import { projectOf } from './document.ts'

export function useMovie(
  input: CaptureOptions,
  busy: MutableRefObject<boolean>,
  setBusy: (v: boolean) => void,
) {
  const { persistent: p } = input
  const [movie, setMovie] = useState<Movie>()
  const [text, status] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const written = !!movie && p.document.nodes.some((n) => n.id === movie.id)
  const run = async (format?: Format) => {
    if (busy.current) return
    busy.current = true
    setBusy(true)
    const doc = p.documentRef.current
    try {
      if (format) {
        setMovie(undefined)
        const abort = new AbortController()
        active.current = abort
        status('正在准备本地编码')
        const result = await renderMovie({
          ...input,
          doc,
          project: projectOf(doc),
          format,
          signal: abort.signal,
          progress: (n) => status('本地编码 ' + n + '%'),
        })
        if (doc !== p.documentRef.current) throw new Error('工程已更新，请重新导出')
        setMovie(result)
        status('导出完成 · ' + result.count + ' 帧')
      } else if (movie && !doc.nodes.some((n) => n.id === movie.id)) {
        status('正在写回视频…')
        await writeMovie(p, movie, doc)
        status('已写回视频节点')
      }
    } catch (error) {
      status(active.current?.signal.aborted ? '已取消导出' : errorMessage(error))
    } finally {
      active.current = null
      busy.current = false
      setBusy(false)
    }
  }
  return { run, movie, written, text, cancel: () => active.current?.abort(), encoding: !!active.current }
}

async function writeMovie(
  p: CaptureOptions['persistent'],
  movie: Movie,
  doc: CaptureOptions['persistent']['document'],
) {
  const next = await appendMovie(doc, movie)
  if (doc !== p.documentRef.current) throw new Error('工程已更新，请重新导出')
  await p.saveCapture?.(next)
  if (doc !== p.documentRef.current) throw new Error('工程已更新，请重新打开核对')
  p.commitDocument(next)
}
