'use client'
import { soundProfileDescription, soundProfileLabel } from '../../../../../../lib/sound-model.ts'
import { asRecord } from '../../../../../../lib/identity-client.ts'
import type { CreationSelectionController } from './useStudioCreation.ts'
import styles from './book-studio.module.css'
import batchStyles from './batch.module.css'

export function CreationSoundControls({
  selection,
  disabled,
  preview,
}: {
  selection: CreationSelectionController
  disabled: boolean
  preview: boolean
}) {
  const { audio, chooseAudio } = selection
  const enabled = audio.profile === 'natural' || audio.profile === 'soft'
  return (
    <div data-testid="creation-sound" className={batchStyles.creationDraftRow}>
      <label className={styles.field}>
        <span>首片动作音效</span>
        <select
          data-testid="creation-sound-profile"
          disabled={disabled}
          value={audio.profile}
          onChange={(event) => {
            const profile = event.currentTarget.value
            if (profile === '' || profile === 'off' || profile === 'natural' || profile === 'soft')
              chooseAudio({ profile, online: !!profile && profile !== 'off' && audio.online })
          }}
        >
          <option value="">沿用默认方案</option>
          {(['natural', 'soft', 'off'] as const).map((profile) => (
            <option key={profile} value={profile}>
              {soundProfileLabel(profile)}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.hint}>
        {audio.profile
          ? soundProfileDescription(audio.profile)
          : '选择自动或轻柔，按镜头匹配已审核的本地音效。'}
        {enabled && (
          <>
            <br />
            {preview ? (
              <label>
                <input
                  type="checkbox"
                  data-testid="creation-sound-online"
                  checked={audio.online}
                  disabled={disabled}
                  onChange={(e) => chooseAudio({ ...audio, online: e.currentTarget.checked })}
                />
                模拟 CC0 检索（仅固定动作词，不联网）
              </label>
            ) : (
              '联网检索未开通，仅使用本地音效。'
            )}
          </>
        )}
      </div>
    </div>
  )
}

function credit(value: unknown) {
  const item = asRecord(value)
  if (
    !item ||
    item.license !== 'CC0-1.0' ||
    typeof item.author !== 'string' ||
    typeof item.source !== 'string' ||
    typeof item.versionId !== 'string' ||
    typeof item.sha256 !== 'string'
  )
    return null
  if (!item.author.trim() || !item.source.trim() || !/^[a-f0-9]{64}$/u.test(item.sha256)) return null
  return item.author + ' · CC0-1.0 · ' + item.source + ' · ' + item.versionId + ' · SHA-256 ' + item.sha256
}

const creditStyle = { overflowWrap: 'anywhere' } as const
const notices = {
  fixture: ' · CC0 离线模拟',
  offline: ' · 检索失败，已回退本地',
  unavailable: ' · 检索未开通，已用本地',
  disabled: '',
}
function knownSearch(value: unknown): value is keyof typeof notices {
  return typeof value === 'string' && Object.hasOwn(notices, value)
}
function summaryOf(value: unknown) {
  const row = asRecord(value)
  if (!row || !Array.isArray(row.externalSounds)) return null
  const { profile, search } = row
  if (profile !== 'natural' && profile !== 'soft' && profile !== 'off') return null
  if (!knownSearch(search)) return null
  if (profile === 'off' && row.externalSounds.length) return null
  const credits = row.externalSounds.map(credit)
  if (credits.includes(null)) return null
  return { profile, notice: notices[search], credits } as const
}

export function FilmSoundSummary({ bound, value }: { bound: boolean; value: unknown }) {
  const record = bound ? summaryOf(value) : null
  if (!record)
    return (
      <>
        <strong>{bound ? '自动混音方案 · 原配音已绑定' : '成片声音'}</strong>
        <p className={styles.hint}>配乐与动作音效的实际使用情况未记录。</p>
      </>
    )
  const { profile, notice, credits } = record
  return (
    <>
      <strong>首片混音 · 原配音已绑定</strong>
      <p className={styles.hint}>
        本地配乐 · 动作音效{soundProfileLabel(profile)}
        {profile !== 'off' &&
          (credits.length ? ' · 已审核音效 ' + credits.length + ' 处' : ' · 使用内置音效')}
        {notice}
      </p>
      {credits.length > 0 && (
        <details className={styles.hint}>
          <summary>音效来源与授权</summary>
          {[...new Set(credits)].map((text) => (
            <p key={text} style={creditStyle}>
              {text}
            </p>
          ))}
        </details>
      )}
    </>
  )
}
