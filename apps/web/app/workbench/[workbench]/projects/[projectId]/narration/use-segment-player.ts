import { useEffect, useRef, useState, type RefObject } from 'react'
import { segmentListenWindow } from '../../../../../../lib/jm-transcription-form.ts'

export type SegmentPlayerState = {
  playerRef: RefObject<HTMLVideoElement | null>
  listen: (beginMs: number | null, endMs: number | null) => void
  message: string | null
}

export function useSegmentPlayer(): SegmentPlayerState {
  const playerRef = useRef<HTMLVideoElement | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [])

  const listen = (beginMs: number | null, endMs: number | null): void => {
    const player = playerRef.current
    const window = segmentListenWindow(beginMs, endMs)
    if (!player) {
      setMessage('回听视频尚未就绪，请稍后重试')
      return
    }
    if (!window) {
      setMessage('该句缺少时间位置，无法回听')
      return
    }
    cleanupRef.current?.()
    setMessage(null)
    const onTimeUpdate = (): void => {
      if (player.currentTime >= window.stopSeconds) {
        player.pause()
        player.removeEventListener('timeupdate', onTimeUpdate)
        cleanupRef.current = null
      }
    }
    cleanupRef.current = () => player.removeEventListener('timeupdate', onTimeUpdate)
    player.addEventListener('timeupdate', onTimeUpdate)
    player.currentTime = window.startSeconds
    void player.play().catch(() => {
      cleanupRef.current?.()
      cleanupRef.current = null
      setMessage('暂时无法回听，请使用视频播放控件重试')
    })
  }

  return { playerRef, listen, message }
}
