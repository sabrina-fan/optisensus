'use client'

import {
  formatByteSize,
  formatDb,
  formatSeconds,
  formatSoundTime,
  mutedShotsLabel,
  shortDigest,
  soundProfileLabel,
} from '../../../../../../lib/sound-model.ts'
import type { SoundExportRecord, SoundVerification } from '../../../../../../lib/sound-types.ts'
import type { EditorSoundState } from './use-editor-sound.ts'
import styles from './editor.module.css'
import sound from './editor-sound.module.css'

function mutedShotsOf(exported: SoundExportRecord): number[] {
  return exported.result.shots.filter((shot) => shot.muted).map((shot) => shot.index)
}

function passedCount(verification: SoundVerification): number {
  return Object.values(verification.checks).filter(Boolean).length
}

function ExportItemButton({
  exported,
  active,
  busy,
  onSelect,
}: {
  exported: SoundExportRecord
  active: boolean
  busy: boolean
  onSelect: (id: string) => void
}) {
  const result = exported.result
  return (
    <button
      type="button"
      className={`${styles.historyButton} ${active ? styles.historyItemActive : ''}`}
      disabled={busy}
      data-testid="editor-sound-export-select"
      data-export-id={exported.id}
      aria-pressed={active}
      onClick={() => onSelect(exported.id)}
    >
      <span className={styles.historyTop}>
        <strong>
          修订 {exported.revision} · {soundProfileLabel(result.profile)}模式
        </strong>
        <span className={styles.badge}>{result.verification.ok ? '校验通过' : '校验失败'}</span>
      </span>
      <span className={styles.historyMeta}>
        关闭镜头：{mutedShotsLabel(mutedShotsOf(exported))} · 动作音效 {result.mix.cues.length} 个 ·{' '}
        {formatSeconds(result.output.durationSeconds)} · {formatByteSize(exported.outputBytes)}
      </span>
      <span className={styles.historyMeta}>
        输出 SHA-256 <code>{shortDigest(exported.outputSha256, 16)}</code> · 导出{' '}
        {formatSoundTime(exported.createdAt)}
      </span>
    </button>
  )
}

function ExportListItem({
  exported,
  active,
  busy,
  onSelect,
}: {
  exported: SoundExportRecord
  active: boolean
  busy: boolean
  onSelect: (id: string) => void
}) {
  const result = exported.result
  const mix = result.mix
  return (
    <li
      className={sound.soundExportItem}
      data-testid="editor-sound-export-item"
      data-export-id={exported.id}
      data-revision={exported.revision}
      data-profile={result.profile}
      data-output-sha256={exported.outputSha256}
      data-output-bytes={exported.outputBytes}
      data-ok={String(result.verification.ok)}
      data-duration-seconds={result.output.durationSeconds}
      data-muted-shots={mutedShotsOf(exported).join(',')}
      data-cue-count={mix.cues.length}
      data-voice-preserved={String(mix.voicePreserved)}
      data-music-present={String(mix.music.present)}
      data-voice-rms-db={mix.voice.rmsDb}
      data-music-rms-db={mix.music.rmsDb}
      data-foley-rms-db={mix.foley.rmsDb}
      data-voice-to-bed-db={mix.voiceToBedDb}
      data-music-samples={mix.music.samples}
      data-file-name={exported.fileName}
      data-active={String(active)}
    >
      <ExportItemButton exported={exported} active={active} busy={busy} onSelect={onSelect} />
    </li>
  )
}

function ExportList({ state }: { state: EditorSoundState }) {
  if (state.exports.length === 0) {
    return (
      <p className={styles.emptyNote} data-testid="editor-sound-exports-empty">
        尚未导出混音；保存音效修订后点击“导出当前音效修订”。
      </p>
    )
  }
  return (
    <ol className={styles.historyList} data-testid="editor-sound-export-list">
      {state.exports.map((exported) => (
        <ExportListItem
          key={exported.id}
          exported={exported}
          active={state.selectedExport?.id === exported.id}
          busy={state.busy !== null}
          onSelect={state.selectExport}
        />
      ))}
    </ol>
  )
}

function ExportPlayer({ exported }: { exported: SoundExportRecord }) {
  return (
    <div className={sound.soundPlayer}>
      <video
        className={sound.soundVideo}
        data-testid="editor-sound-export-video"
        data-export-id={exported.id}
        data-src={exported.playback.url}
        src={exported.playback.url}
        controls
        playsInline
        preload="metadata"
      />
      <p className={styles.hint}>
        导出文件 {exported.fileName} · 源修订 {exported.revision} · 计划摘要{' '}
        <code>{shortDigest(exported.planDigest, 12)}</code>
      </p>
    </div>
  )
}

function ExportOutput({ exported }: { exported: SoundExportRecord }) {
  const { output, frames } = exported.result
  return (
    <div
      className={sound.soundReport}
      data-testid="editor-sound-export-output"
      data-video-codec={output.video.codec}
      data-video-frame-count={output.video.frameCount}
      data-video-fps={output.video.fps}
      data-video-width={output.video.width}
      data-video-height={output.video.height}
      data-audio-codec={output.audio.codec}
      data-audio-sample-rate={output.audio.sampleRate}
      data-audio-channels={output.audio.channels}
      data-duration-seconds={output.durationSeconds}
      data-output-bytes={exported.outputBytes}
      data-output-sha256={exported.outputSha256}
      data-frame-count={frames.count}
      data-timestamps-digest={frames.timestampsDigest}
      data-pixels-digest={frames.pixelsDigest}
    >
      <strong>输出规格与时长</strong>
      <span>
        视频 {output.video.codec.toUpperCase()} {output.video.width}×{output.video.height} @{' '}
        {output.video.fps}fps · {output.video.frameCount} 帧 · 时间戳{' '}
        <code>{shortDigest(frames.timestampsDigest, 12)}</code> · 像素{' '}
        <code>{shortDigest(frames.pixelsDigest, 12)}</code>
      </span>
      <span>
        音频 {output.audio.codec.toUpperCase()} {output.audio.sampleRate}Hz / {output.audio.channels}ch · 整片{' '}
        {formatSeconds(output.durationSeconds)}（视频 {formatSeconds(output.video.durationSeconds)} · 音频{' '}
        {formatSeconds(output.audio.durationSeconds)}）· {formatByteSize(exported.outputBytes)} · SHA-256{' '}
        <code>{shortDigest(exported.outputSha256, 16)}</code>
      </span>
    </div>
  )
}

function ExportMix({ exported }: { exported: SoundExportRecord }) {
  const mix = exported.result.mix
  return (
    <div
      className={sound.soundReport}
      data-testid="editor-sound-export-mix"
      data-voice-rms-db={mix.voice.rmsDb}
      data-music-rms-db={mix.music.rmsDb}
      data-foley-rms-db={mix.foley.rmsDb}
      data-bed-rms-db={mix.bed.rmsDb}
      data-voice-to-bed-db={mix.voiceToBedDb}
      data-voice-preserved={String(mix.voicePreserved)}
      data-music-present={String(mix.music.present)}
      data-voice-samples={mix.voiceSamples}
      data-music-samples={mix.music.samples}
      data-foley-present={String(mix.foley.present)}
      data-limited-samples={mix.limitedSamples}
    >
      <strong>混音电平与口播保留</strong>
      <span>
        口播 {formatDb(mix.voice.rmsDb)} · 配乐 {formatDb(mix.music.rmsDb)} · 音效 {formatDb(mix.foley.rmsDb)}{' '}
        · 人声/伴奏 {formatDb(mix.voiceToBedDb)} · 口播保留 {mix.voicePreserved ? '是' : '否'} · 配乐仍在{' '}
        {mix.music.present ? '是' : '否'}（{mix.music.samples} samples）
      </span>
      <span>
        口播 {mix.voiceSamples} samples · 配乐 {formatSeconds(mix.music.samples / mix.sampleRate)} · 限幅{' '}
        {mix.limitedSamples} samples · 补零 {mix.voicePaddedSamples} samples
      </span>
      <ul className={styles.segmentList}>
        {mix.shots.map((shot) => (
          <li
            key={shot.index}
            className={styles.segmentItem}
            data-testid="editor-sound-mix-shot"
            data-shot-index={shot.index}
            data-voice-rms-db={shot.voice.rmsDb}
            data-music-rms-db={shot.music.rmsDb}
            data-foley-rms-db={shot.foley.rmsDb}
            data-cue-count={shot.cueCount}
          >
            <span className={styles.segmentTag}>镜头 {shot.index + 1}</span>帧 {shot.fromFrame}-{shot.toFrame}{' '}
            · 口播 {formatDb(shot.voice.rmsDb)} · 配乐 {formatDb(shot.music.rmsDb)} · 音效{' '}
            {formatDb(shot.foley.rmsDb)} · {shot.cueCount} 个音效
          </li>
        ))}
      </ul>
    </div>
  )
}

function ExportMixCues({ exported }: { exported: SoundExportRecord }) {
  const cues = exported.result.mix.cues
  return (
    <div className={styles.listBlock}>
      <span className={styles.fieldLabel}>本版混入的动作音效</span>
      {cues.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-sound-mix-cues-empty">
          本版无动作音效；完整口播与固定配乐仍保留在成片中。
        </p>
      ) : (
        <ul className={styles.rows}>
          {cues.map((cue) => (
            <li
              key={cue.actionId}
              className={styles.row}
              data-testid="editor-sound-mix-cue"
              data-action-id={cue.actionId}
              data-frame={cue.frame}
              data-sample-start={cue.sampleStart}
              data-shot-index={cue.shotIndex}
              data-applied-gain-db={cue.appliedGainDb}
              data-rendered-samples={cue.renderedSamples}
              data-local-duck-db={cue.localDuckDb}
              data-builtin={String(cue.builtin)}
              data-source={cue.source}
              data-license={cue.license}
            >
              <span className={sound.soundRowMain}>
                帧 {cue.frame} · sample {cue.sampleStart} · 增益 {formatDb(cue.appliedGainDb)} · 渲染{' '}
                {cue.renderedSamples} samples · 本地避让 {formatDb(cue.localDuckDb, 1)}
              </span>
              <span className={styles.hint}>
                {cue.builtin ? '内置合成' : '外部素材'} · {cue.source} · {cue.license}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ExportVerification({ state, exported }: { state: EditorSoundState; exported: SoundExportRecord }) {
  const verification = exported.result.verification
  const passed = passedCount(verification)
  const total = Object.keys(verification.checks).length
  return (
    <div
      className={sound.soundVerification}
      data-testid="editor-sound-export-verification"
      data-ok={String(verification.ok)}
      data-check-count={total}
      data-passed-count={passed}
      data-failures={verification.failures.join(',')}
    >
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>
          结果核对：{verification.ok ? `通过（${passed}/${total} 项）` : `未通过（${passed}/${total} 项）`}
        </span>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={state.busy !== null}
          data-testid="editor-sound-verify"
          onClick={() => void state.verify(exported.id)}
        >
          {state.busy === 'verify' ? '复核中…' : '复核存储结果'}
        </button>
      </div>
      {verification.failures.length > 0 ? (
        <p className={styles.warning}>未通过项：{verification.failures.join('、')}</p>
      ) : (
        <p className={styles.hint}>复核核对输出摘要、帧时间戳/像素签名、音效位置、口播保留与授权记录。</p>
      )}
    </div>
  )
}

function ExportDetail({ state }: { state: EditorSoundState }) {
  const exported = state.selectedExport
  if (!exported) return null
  return (
    <div
      className={sound.soundExportDetail}
      data-testid="editor-sound-export-detail"
      data-export-id={exported.id}
      data-revision={exported.revision}
      data-profile={exported.result.profile}
      data-ok={String(exported.result.verification.ok)}
    >
      <div className={styles.panelHead}>
        <div>
          <h3>
            当前播放：修订 {exported.revision} · {soundProfileLabel(exported.result.profile)}模式
          </h3>
          <p className={styles.note}>{exported.fileName}</p>
        </div>
        <span className={styles.badge}>{exported.result.verification.ok ? '可播放' : '待修正'}</span>
      </div>
      <ExportPlayer exported={exported} />
      <ExportOutput exported={exported} />
      <ExportMix exported={exported} />
      <ExportMixCues exported={exported} />
      <ExportVerification state={state} exported={exported} />
    </div>
  )
}

export function EditorSoundExports({ state }: { state: EditorSoundState }) {
  return (
    <section className={sound.soundSection} data-testid="editor-sound-exports">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>服务端混音导出</p>
          <h3>导出记录、播放与电平核对</h3>
          <p className={styles.note}>
            导出在服务端沙箱内完成配乐合成、动作音效编排、混音、限幅与封装，再经平台写授权保存并生成播放授权。
          </p>
        </div>
        <span className={styles.badge} data-testid="editor-sound-export-count">
          {state.exports.length} 次导出
        </span>
      </div>
      <ExportList state={state} />
      <ExportDetail state={state} />
    </section>
  )
}
