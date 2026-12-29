'use client'

import { useState } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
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
          可查看已有配对、底稿和校订结果。需补充原片或文案，请联系可写成员。
        </p>
      ) : null}
    </>
  )
}

function PairingCounts({ board }: { board: WorkspaceState['board'] }) {
  return (
    <p className={styles.note}>
      原片 {board?.videos.length ?? 0} · 文案 {board?.scripts.length ?? 0} · 未配对{' '}
      {board?.unmatchedScripts.length ?? 0}
    </p>
  )
}

function WorkspaceToolbar({ state, canWrite }: { state: WorkspaceState; canWrite: boolean }) {
  return (
    <>
      <WorkspaceMessages state={state} canWrite={canWrite} />
      <div className={styles.boardTools}>
        {canWrite && state.board && (
          <PairingUploadPanel uploads={state.uploads} canWrite={canWrite} busy={state.busy} />
        )}
        <PairingCounts board={state.board} />
        <ActionButton
          label="刷新"
          testId="pairing-refresh-board"
          variant="secondary"
          busy={state.loading}
          disabled={state.loading}
          onClick={() => void state.refreshBoard()}
        />
      </div>
      {state.loading && !state.board ? (
        <p className={styles.note} data-testid="pairing-loading">
          正在加载原片、文案与底稿…
        </p>
      ) : null}
    </>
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
  const state = useScriptPairingWorkspace(workspaceId, projectId, canWrite)
  const board = state.board
  const [open, setOpen] = useState(true)
  const inspector = board && {
    label: '文案与转写设置',
    open,
    onOpenChange: setOpen,
    children: (
      <div className={styles.stack}>
        <PairingScriptList
          scripts={board.scripts}
          unmatched={board.unmatchedScripts}
          canWrite={canWrite}
          busy={state.busy}
          onRename={(scriptId, fileName) => void state.renameScript(scriptId, fileName)}
          onRemove={(scriptId) => void state.removeScript(scriptId)}
        />
        <PairingModelPanel model={state.model} canWrite={canWrite} busy={state.busy} />
      </div>
    ),
  }
  return (
    <div className={styles.page} data-testid="script-pairing-workspace" data-can-write={String(canWrite)}>
      <WorkspaceLayout
        variant="browser"
        label="原片与配稿"
        toolbar={<WorkspaceToolbar state={state} canWrite={canWrite} />}
        {...(inspector && { inspector })}
      >
        {board && (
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
        )}
      </WorkspaceLayout>
    </div>
  )
}
