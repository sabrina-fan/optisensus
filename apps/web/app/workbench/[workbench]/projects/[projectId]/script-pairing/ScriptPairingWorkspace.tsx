'use client'

import { ActionButton, FormMessage } from '@optisensus/ui'
import { PairingModelPanel } from './PairingModelPanel.tsx'
import { PairingScriptList } from './PairingScriptList.tsx'
import { PairingUploadPanel } from './PairingUploadPanel.tsx'
import { PairingVideoList } from './PairingVideoList.tsx'
import { useScriptPairingWorkspace } from './use-script-pairing-workspace.ts'
import styles from './script-pairing.module.css'

type WorkspaceState = ReturnType<typeof useScriptPairingWorkspace>

function WorkspaceMessages({ state, canWrite }: { state: WorkspaceState; canWrite: boolean }) {
  return (
    <>
      {state.loadError ? (
        <FormMessage kind="error" testId="pairing-load-error">
          {state.loadError}
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="pairing-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="pairing-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="pairing-readonly-note">
          当前账号为只读成员：可查看原片配对、底稿证据与校订结果，不能上传、改名、选择文案、保存手稿、转写或保存校订。
        </p>
      ) : null}
    </>
  )
}

function WorkspaceToolbar({ state }: { state: WorkspaceState }) {
  return (
    <div className={styles.rowBetween}>
      <p className={styles.note}>
        原片 {state.board?.videos.length ?? 0} 个 · 文案 {state.board?.scripts.length ?? 0} 份 · 未配对文案{' '}
        {state.board?.unmatchedScripts.length ?? 0} 份
      </p>
      <ActionButton
        label="刷新原片配稿"
        testId="pairing-refresh-board"
        variant="secondary"
        busy={state.loading}
        disabled={state.loading}
        onClick={() => void state.refreshBoard()}
      />
    </div>
  )
}

export function ScriptPairingWorkspace({
  workspaceId,
  projectId,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const state = useScriptPairingWorkspace(workspaceId, projectId)
  const board = state.board
  return (
    <div className={styles.page} data-testid="script-pairing-workspace" data-can-write={String(canWrite)}>
      <WorkspaceMessages state={state} canWrite={canWrite} />
      <WorkspaceToolbar state={state} />
      {state.loading && !board ? (
        <p className={styles.note} data-testid="pairing-loading">
          正在加载原片、文案与底稿…
        </p>
      ) : null}
      {board ? (
        <>
          <div className={styles.topGrid}>
            <div className={styles.stack}>
              <PairingUploadPanel uploads={state.uploads} canWrite={canWrite} busy={state.busy} />
              <PairingModelPanel model={state.model} canWrite={canWrite} busy={state.busy} />
            </div>
            <PairingScriptList
              scripts={board.scripts}
              unmatched={board.unmatchedScripts}
              canWrite={canWrite}
              busy={state.busy}
              onRename={(scriptId, fileName) => void state.renameScript(scriptId, fileName)}
              onRemove={(scriptId) => void state.removeScript(scriptId)}
            />
          </div>
          <PairingVideoList
            videos={board.videos}
            scripts={board.scripts}
            model={state.model}
            canWrite={canWrite}
            busy={state.busy}
            onChoice={state.selectChoice}
            onSaveManuscript={(videoId, text) => void state.saveManuscript(videoId, text)}
            onTranscribe={(videoId, scriptId) => void state.transcribe(videoId, scriptId)}
            onRefreshDraft={(videoId) => void state.refreshDraft(videoId)}
            onSaveCorrections={(videoId, sentences) => void state.saveCorrections(videoId, sentences)}
          />
        </>
      ) : null}
    </div>
  )
}
