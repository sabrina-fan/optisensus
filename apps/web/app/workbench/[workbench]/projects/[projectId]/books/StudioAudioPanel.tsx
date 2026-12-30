'use client'

import type { StudioAudio, StudioDraft, StudioLock } from '../../../../../../lib/book-studio-client.ts'
import { secondsOf } from './book-studio-format.ts'
import styles from './book-studio.module.css'
import previewStyles from './preview.module.css'

function UploadAudioField({ busy, onUpload }: { busy: string | null; onUpload: (file: File) => void }) {
  return (
    <label className={styles.fileField}>
      <span>上传配音</span>
      <input
        type="file"
        accept="audio/*,.wav,.mp3,.m4a"
        data-testid="book-studio-audio-input"
        disabled={busy !== null}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onUpload(file)
        }}
      />
    </label>
  )
}

function AudioCard({ audio }: { audio: StudioAudio }) {
  return (
    <div
      className={previewStyles.audioCard}
      data-testid="book-studio-audio"
      data-version-id={audio.versionId}
      data-duration={audio.duration}
      data-sha256={audio.sha256}
    >
      <strong>已绑定配音</strong>
      <span>
        {audio.fileName} · {audio.duration.toFixed(1)} 秒 · {audio.contentType}
      </span>
      <code className={previewStyles.hash}>sha256 {audio.sha256.slice(0, 16)}…</code>
    </div>
  )
}

function LockSummary({ locked }: { locked: StudioLock }) {
  return (
    <div
      className={previewStyles.lockCard}
      data-testid="book-studio-locked-summary"
      data-match={locked.match}
      data-captions={locked.captions.length}
      data-duration={locked.duration}
      data-frames={locked.frames}
      data-script-hash={locked.scriptHash}
      data-audio-hash={locked.audioHash}
    >
      <strong>输入快照已锁定</strong>
      <span>
        匹配度 {(locked.match * 100).toFixed(1)}% · 时长 {locked.duration.toFixed(1)} 秒 · {locked.frames} 帧
        · {locked.fps} fps · {locked.captions.length} 条字幕
      </span>
      <code className={previewStyles.hash}>
        脚本 {locked.scriptHash.slice(0, 12)}… · 配音 {locked.audioHash.slice(0, 12)}…
      </code>
    </div>
  )
}

function CaptionList({ locked }: { locked: StudioLock }) {
  return (
    <ul className={previewStyles.captionList} data-testid="book-studio-captions">
      {locked.captions.map((caption, index) => (
        <li
          key={`${caption.from}-${index}`}
          data-testid="book-studio-caption"
          data-from={caption.from}
          data-to={caption.to}
        >
          <span className={previewStyles.time}>
            {secondsOf(caption.from, locked.fps)}–{secondsOf(caption.to, locked.fps)}
          </span>
          <span>{caption.text}</span>
        </li>
      ))}
    </ul>
  )
}

export function AudioPanel({
  draft,
  busy,
  canWrite,
  onUploadAudio,
  onLock,
}: {
  draft: StudioDraft
  busy: string | null
  canWrite: boolean
  onUploadAudio: (file: File) => void
  onLock: () => void
}) {
  return (
    <div className={`${styles.subPanel} ${styles.audioSurface}`} data-testid="book-studio-audio-panel">
      <div className={styles.cardHead}>
        <div>
          <h3>配音与逐词字幕对齐</h3>
          {canWrite && <p className={styles.hint}>上传完整配音，按口播时间锁定文案和字幕。</p>}
        </div>
      </div>
      {canWrite ? <UploadAudioField busy={busy} onUpload={onUploadAudio} /> : null}
      {draft.audio ? (
        <AudioCard audio={draft.audio} />
      ) : (
        <p className={styles.note} data-testid="book-studio-no-audio">
          尚未上传配音。
        </p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="book-studio-lock"
          disabled={busy !== null || !canWrite || !draft.audio}
          onClick={onLock}
        >
          {busy === 'lock' ? '对齐中…' : '锁定并生成字幕对齐'}
        </button>
      </div>
      {draft.locked ? <LockSummary locked={draft.locked} /> : null}
      {draft.locked ? <CaptionList locked={draft.locked} /> : null}
    </div>
  )
}
