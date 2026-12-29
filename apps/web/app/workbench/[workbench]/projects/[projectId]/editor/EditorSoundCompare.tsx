'use client'

import { formatDb, shortDigest, soundProfileLabel } from '../../../../../../lib/sound-model.ts'
import type { SoundComparison } from '../../../../../../lib/sound-types.ts'
import type { EditorSoundState } from './use-editor-sound.ts'
import styles from './editor.module.css'
import sound from './editor-sound.module.css'

const CHECK_LABELS: Record<string, string> = {
  videoFramesEqual: '画面帧一致',
  timestampsEqual: '时间戳一致',
  pixelsEqual: '画面像素一致',
  audioDecoded: '音频可解码',
  voicePreserved: '旁白/口播保留',
  musicPresent: '固定配乐仍在',
  licensesApproved: '素材授权通过',
}

function yesNo(value: boolean): string {
  return value ? '是' : '否'
}

function shotNames(shots: readonly number[]): string {
  if (shots.length === 0) return '无'
  return shots.map((index) => `镜头 ${index + 1}`).join('、')
}

function dominantLabel(comparison: SoundComparison): string {
  if (comparison.dominantShot === null) return '无'
  return `镜头 ${comparison.dominantShot + 1}`
}

function CompareChecks({ comparison }: { comparison: SoundComparison }) {
  return (
    <ul className={styles.segmentList} data-testid="editor-sound-compare-checks">
      {Object.entries(comparison.checks).map(([key, passed]) => (
        <li
          key={key}
          className={styles.segmentItem}
          data-testid="editor-sound-compare-check"
          data-check={key}
          data-passed={String(passed)}
        >
          <span className={styles.segmentTag}>{passed ? '通过' : '未通过'}</span>
          {CHECK_LABELS[key] ?? key}
        </li>
      ))}
    </ul>
  )
}

function CompareShots({ comparison }: { comparison: SoundComparison }) {
  return (
    <ul className={styles.rows} data-testid="editor-sound-compare-shots">
      {comparison.shots.map((shot) => (
        <li
          key={shot.index}
          className={styles.row}
          data-testid="editor-sound-compare-shot"
          data-shot-index={shot.index}
          data-from-frame={shot.fromFrame}
          data-to-frame={shot.toFrame}
          data-samples={shot.samples}
          data-diff-rms={shot.diffRms}
          data-diff-rms-db={shot.diffRmsDb ?? ''}
          data-diff-fraction={shot.diffFraction}
          data-correlation={shot.correlation}
        >
          <span className={sound.soundRowMain}>
            镜头 {shot.index + 1}（帧 {shot.fromFrame}-{shot.toFrame}）· 差异 RMS{' '}
            {formatDb(shot.diffRmsDb, 2)} · 差异占比 {(shot.diffFraction * 100).toFixed(3)}% · 相关度{' '}
            {shot.correlation.toFixed(6)}
          </span>
          <span className={styles.hint}>{shot.samples} samples 对比</span>
        </li>
      ))}
    </ul>
  )
}

type CompareFlags = {
  voicePreserved: boolean
  musicPresent: boolean
  licensesApproved: boolean
  dominantShot: number | ''
  totalDiffRmsDb: number | ''
}

function compareFlagsOf(comparison: SoundComparison): CompareFlags {
  return {
    voicePreserved: comparison.checks.voicePreserved === true,
    musicPresent: comparison.checks.musicPresent === true,
    licensesApproved: comparison.checks.licensesApproved === true,
    dominantShot: comparison.dominantShot === null ? '' : comparison.dominantShot,
    totalDiffRmsDb: comparison.totalDiffRmsDb ?? '',
  }
}

function CompareResult({ comparison }: { comparison: SoundComparison }) {
  const flags = compareFlagsOf(comparison)
  return (
    <div
      className={sound.soundReport}
      data-testid="editor-sound-compare"
      data-ok={String(comparison.ok)}
      data-left-export-id={comparison.leftExportId}
      data-right-export-id={comparison.rightExportId}
      data-left-revision={comparison.leftRevision}
      data-right-revision={comparison.rightRevision}
      data-left-profile={comparison.leftProfile}
      data-right-profile={comparison.rightProfile}
      data-video-frames-equal={String(comparison.videoFramesEqual)}
      data-timestamps-equal={String(comparison.timestampsEqual)}
      data-pixels-equal={String(comparison.pixelsEqual)}
      data-identical={String(comparison.identical)}
      data-diff-localized={String(comparison.diffLocalized)}
      data-dominant-shot={flags.dominantShot}
      data-changed-shots={comparison.changedShots.join(',')}
      data-samples-compared={comparison.samplesCompared}
      data-total-diff-rms={comparison.totalDiffRms}
      data-total-diff-rms-db={flags.totalDiffRmsDb}
      data-voice-preserved={String(flags.voicePreserved)}
      data-music-present={String(flags.musicPresent)}
      data-licenses-approved={String(flags.licensesApproved)}
    >
      <strong>
        对比修订 {comparison.leftRevision}（{soundProfileLabel(comparison.leftProfile)}）↔ 修订{' '}
        {comparison.rightRevision}（{soundProfileLabel(comparison.rightProfile)}）
      </strong>
      <span>
        画面帧一致：{yesNo(comparison.videoFramesEqual)} · 时间戳一致：
        {yesNo(comparison.timestampsEqual)} · 像素一致：
        {yesNo(comparison.pixelsEqual)} · 声音完全一致：
        {yesNo(comparison.identical)} · 差异集中于单镜：
        {yesNo(comparison.diffLocalized)}（主差异 {dominantLabel(comparison)}）· 差异镜头：
        {shotNames(comparison.changedShots)}
      </span>
      <span>
        总差异 RMS {formatDb(comparison.totalDiffRmsDb, 2)} · 对比 {comparison.samplesCompared} samples ·
        旁白保留 {yesNo(flags.voicePreserved)} · 配乐仍在 {yesNo(flags.musicPresent)} · 授权通过{' '}
        {yesNo(flags.licensesApproved)}
      </span>
      <CompareChecks comparison={comparison} />
      <CompareShots comparison={comparison} />
    </div>
  )
}

function compareOptionLabel(exported: EditorSoundState['exports'][number]): string {
  return `修订 ${exported.revision} · ${soundProfileLabel(exported.result.profile)} · ${shortDigest(
    exported.outputSha256,
    8,
  )}`
}

function CompareSelect({
  exports,
  value,
  testId,
  disabled,
  onChange,
}: {
  exports: EditorSoundState['exports']
  value: string
  testId: string
  disabled: boolean
  onChange: (id: string) => void
}) {
  return (
    <select
      data-testid={testId}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {exports.map((exported) => (
        <option key={exported.id} value={exported.id}>
          {compareOptionLabel(exported)}
        </option>
      ))}
    </select>
  )
}

export function EditorSoundCompare({ state }: { state: EditorSoundState }) {
  const disabled = state.busy !== null
  const canCompare = state.exports.length >= 2 && state.leftExportId !== '' && state.rightExportId !== ''
  return (
    <section className={sound.soundSection} data-testid="editor-sound-compare-section">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>两版导出对比</p>
          <h3>画面、时间戳与分镜混音差异</h3>
          <p className={styles.note}>
            对比两版导出文件：核对画面帧/时间戳/像素签名、整片及分镜音频差异、旁白与固定配乐保留及素材授权。
          </p>
        </div>
        <span className={styles.badge}>离线解码对比</span>
      </div>
      {state.exports.length < 2 ? (
        <p className={styles.emptyNote} data-testid="editor-sound-compare-empty">
          至少导出两版混音后可对比（例如自动模式与仅关闭首镜音效的两版）。
        </p>
      ) : (
        <div className={sound.soundCompareControls}>
          <label className={styles.field}>
            左侧版本
            <CompareSelect
              exports={state.exports}
              value={state.leftExportId}
              testId="editor-sound-compare-left"
              disabled={disabled}
              onChange={state.selectCompareLeft}
            />
          </label>
          <label className={styles.field}>
            右侧版本
            <CompareSelect
              exports={state.exports}
              value={state.rightExportId}
              testId="editor-sound-compare-right"
              disabled={disabled}
              onChange={state.selectCompareRight}
            />
          </label>
          <button
            type="button"
            className="os-button os-button--primary"
            disabled={disabled || !canCompare}
            data-testid="editor-sound-compare-run"
            onClick={() => void state.compare()}
          >
            {state.busy === 'compare' ? '对比中…' : '对比两版导出'}
          </button>
        </div>
      )}
      {state.comparison ? <CompareResult comparison={state.comparison} /> : null}
    </section>
  )
}
