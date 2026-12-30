'use client'

import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { ProjectChange, ProjectChangeBusy } from './project-change.ts'
import { useStudioEntry } from './use-studio-entry.ts'
import { openNarrationSession } from '../../../../../../lib/narration-api.ts'
import type { AccessLoss } from '../../../../../../lib/narration-access.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type { NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { LibraryManager } from './LibraryManager.tsx'
import { NarrationEditor } from './NarrationEditor.tsx'
import { NarrationModelsPanel } from './NarrationModelsPanel.tsx'
import { NarrationTaskList } from './NarrationTaskList.tsx'
import studio from './studio.module.css'
import styles from './narration.module.css'
import { useNarrationData } from './use-narration-data.ts'
import { useNarrationEditor } from './use-narration-editor.ts'
import { useNarrationRecycle } from './use-narration-recycle.ts'

type NarrationDataState = ReturnType<typeof useNarrationData>
type EditorState = ReturnType<typeof useNarrationEditor>

function NoticeBar({ notice }: { notice: NarrationNotice | null }) {
  if (!notice) return null
  return (
    <p
      className={notice.tone === 'ok' ? styles.noticeOk : styles.noticeError}
      role={notice.tone === 'ok' ? 'status' : 'alert'}
      data-testid="narration-notice"
      data-tone={notice.tone}
    >
      {notice.text}
    </p>
  )
}

function WorkspaceStatus({ loading, error, retry }: Pick<NarrationDataState, 'loading' | 'error' | 'retry'>) {
  if (loading) {
    return (
      <p className={styles.metaText} data-testid="narration-loading">
        正在加载授权模型、预算、素材库与口播任务…
      </p>
    )
  }
  if (!error) return null
  return (
    <p className={styles.noticeError} data-testid="narration-load-error">
      {error}{' '}
      <button type="button" className={styles.ghostButton} onClick={retry}>
        重新加载任务与授权
      </button>
    </p>
  )
}

function editorPromptProps(editor: EditorState) {
  return {
    promptLoadError: editor.promptLoadError,
    refreshPrompts: editor.refreshPrompts,
    prompts: editor.prompts,
    shootingMode: editor.shootingMode,
    wardrobe: editor.wardrobe,
    promptDrafts: editor.promptDrafts,
    tailFramePreviewUrl: editor.previewUrl,
    onShootingModeChange: editor.setShootingMode,
    onWardrobeChange: editor.setWardrobe,
    onPromptDraftChange: editor.setPromptDraft,
    onResetSegmentPrompt: editor.resetSegmentPrompt,
    onSavePrompts: editor.savePrompts,
    onUploadFirstSegment: editor.uploadFirstSegment,
    onExtractTailFrame: editor.extractTailFrame,
  }
}

function editorBudgetProps(editor: EditorState) {
  return {
    budget: editor.budget,
    budgetCapDraft: editor.budgetCapDraft,
    budgetLoading: editor.budgetLoading,
    budgetConflict: editor.budgetConflict,
    onBudgetCapDraftChange: editor.setBudgetCapDraft,
    onRefreshBudget: editor.refreshBudget,
    onSaveBudgetCap: editor.saveBudgetCap,
    onReserveSegmentBudget: editor.reserveSegment,
    onReleaseBudgetRequest: editor.releaseBudgetRequest,
  }
}

type EditorPanelProps = Pick<
  ContentProps,
  'workspaceId' | 'projectId' | 'canWrite' | 'children' | 'editor' | 'setNotice'
> & {
  projectHeader?: React.ReactNode
  notice?: React.ReactNode
  models: readonly ModelCapability[]
  libraries: NarrationDataState['libraries']
}

function NarrationEditorPanel({ children, editor, ...context }: EditorPanelProps) {
  return (
    <NarrationEditor
      {...context}
      modelPanel={children}
      form={editor.form}
      currentTask={editor.currentTask}
      segmentDrafts={editor.segmentDrafts}
      busy={editor.busy}
      formError={editor.formError}
      onFieldChange={editor.setField}
      onModelChange={editor.setModel}
      onParameterChange={editor.setParameter}
      onSegmentFieldChange={editor.setSegmentField}
      onSave={editor.save}
      onApplyLibrary={editor.applyLibrary}
      onGenerate={editor.generate}
      onTranscriptionSucceeded={editor.syncTaskAfterTranscription}
      onSegmentTaskChanged={editor.syncTaskAfterSegment}
      onGenerationTaskChanged={editor.syncTaskAfterGeneration}
      onPlan={editor.plan}
      onCalibrate={editor.calibrate}
      onSaveSegments={editor.saveSegments}
      tour={editor.tour}
      onTourFieldChange={editor.setTourField}
      {...editorPromptProps(editor)}
      {...editorBudgetProps(editor)}
      references={editor.references}
      onOpenTask={editor.openTask}
      draft={editor.draft}
      onRestartTask={editor.syncTaskAfterRestart}
      onSyncTaskTemplate={editor.syncTaskAfterTemplate}
    />
  )
}

type RecycleState = ReturnType<typeof useNarrationRecycle>

const emptyModels: readonly ModelCapability[] = []

type ContentProps = {
  actor: string
  projectNavigation?: React.ReactNode
  children: React.ReactNode
  workspaceId: string
  projectId: string
  canWrite: boolean
  notice: NarrationNotice | null
  setNotice: (notice: NarrationNotice | null) => void
  data: NarrationDataState
  editor: EditorState
  recycle: RecycleState
}
function ViewerStart({ data }: { data: NarrationDataState }) {
  if (data.loading || data.error) return null
  const available = data.tasks.length > 0
  return (
    <section className={studio.viewer}>
      <h2>{available ? '选择任务查看作品' : '项目里还没有任务'}</h2>
      <p>
        {available
          ? '从任务列表打开口播或带看，查看分镜、成片和历史版本。'
          : '当前为只读。可以返回工作台切换项目，或联系项目管理员申请编辑权限。'}
      </p>
    </section>
  )
}

function WorkspaceContent(props: ContentProps) {
  const { workspaceId, projectId, canWrite, notice, setNotice, data, editor } = props
  const models = data.models?.models ?? emptyModels
  const browsing = !canWrite && !editor.currentTask
  const modelPanel = (
    <section id="jm-models" tabIndex={-1}>
      {!browsing && <a href="#jm-index">返回工具目录</a>}
      <NarrationModelsPanel models={data.models} onRefresh={data.reloadModels} setNotice={setNotice} />
    </section>
  )
  return (
    <div className={styles.page} data-testid="narration-workspace">
      <WorkspaceLayout
        variant="editor"
        label="稿件与分镜"
        tools={{ label: '任务与项目', children: <TaskSidebar {...props} /> }}
      >
        <div className={studio.main}>
          {browsing ? (
            <>
              {props.children}
              <NoticeBar notice={notice} />
              <WorkspaceStatus {...data} />
              <ViewerStart data={data} />
              {modelPanel}
            </>
          ) : (
            <>
              <WorkspaceStatus {...data} />
              <NarrationEditorPanel
                projectHeader={props.children}
                notice={notice ? <NoticeBar notice={notice} /> : null}
                workspaceId={workspaceId}
                projectId={projectId}
                models={models}
                libraries={data.libraries}
                canWrite={canWrite}
                editor={editor}
                setNotice={setNotice}
              >
                {modelPanel}
              </NarrationEditorPanel>
            </>
          )}
        </div>
      </WorkspaceLayout>
    </div>
  )
}

type StudioProps = {
  panels?: React.ReactNode
  actor: string
  returnScope: string | null
  workspaceId: string
  projectId: string
  projectNavigation?: React.ReactNode
  children: React.ReactNode
  canWrite: boolean
}

const recovery = {
  expired: ['登录已失效', '请重新登录后再打开项目。', '重新登录'],
  denied: ['无法访问此项目', '请联系项目管理员恢复权限，再重新检查。', '重新检查权限'],
  changed: ['登录账号已切换', '请按当前账号的权限重新打开项目。', '按当前账号重新加载'],
} as const

function AccessNotice({ reason }: { reason: AccessLoss }) {
  const [title, description, action] = recovery[reason]
  const actions = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    actions.current?.querySelector<HTMLElement>('button, a')?.focus()
  }, [])
  return (
    <section className={studio.main}>
      <div className={studio.viewer} role="alert">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className={styles.actions} ref={actions}>
        {reason === 'expired' ? (
          <a className={styles.primaryButton} href="/login">
            {action}
          </a>
        ) : (
          <button type="button" className={styles.primaryButton} onClick={() => window.location.reload()}>
            {action}
          </button>
        )}
        <a className={styles.ghostButton} href="/workbench">
          返回工作台
        </a>
      </div>
    </section>
  )
}

export function StudioWorkspace(props: StudioProps) {
  const { workspaceId, projectId, actor } = props
  const [loss, setLoss] = useState<AccessLoss | null>(null)
  const [temporary, setTemporary] = useState(false)
  useLayoutEffect(() => {
    const { check: verify, release } = openNarrationSession(workspaceId, projectId, actor, setLoss)
    const check = () => {
      void verify().then(
        () => setTemporary(false),
        () => setTemporary(true),
      )
    }
    window.addEventListener('focus', check)
    return () => {
      window.removeEventListener('focus', check)
      release()
    }
  }, [workspaceId, projectId, actor])
  if (loss) return <AccessNotice reason={loss} />
  return (
    <>
      {temporary && (
        <p role="alert">
          暂时无法核对账号，已保留当前内容。{' '}
          <button type="button" className={styles.ghostButton} onClick={() => window.location.reload()}>
            重新检查账号
          </button>
        </p>
      )}
      <ActiveWorkspace {...props} />
      {props.panels}
    </>
  )
}

function ActiveWorkspace({
  actor,
  returnScope,
  workspaceId,
  projectId,
  children,
  projectNavigation,
  canWrite,
}: StudioProps) {
  const data = useNarrationData(workspaceId, projectId)
  const [notice, setNotice] = useState<NarrationNotice | null>(null)
  const models = data.models?.models ?? []
  const editor = useNarrationEditor({
    actor,
    returnScope,
    workspaceId,
    projectId,
    models,
    canWrite,
    setNotice,
    reloadTasks: data.reloadTasks,
    reloadModels: data.reloadModels,
  })
  useStudioEntry(data, editor.openTask, () =>
    setNotice({ tone: 'error', text: '当前项目找不到该任务，请从任务列表重新选择。' }),
  )
  const recycle = useNarrationRecycle({
    workspaceId,
    projectId,
    canWrite,
    busy: editor.busy,
    setNotice,
    reloadTasks: data.reloadTasks,
    reloadTrash: data.reloadTrash,
    clearDeletedTask: editor.clearDeletedTask,
  })
  return (
    <WorkspaceContent
      actor={actor}
      projectNavigation={projectNavigation}
      workspaceId={workspaceId}
      projectId={projectId}
      canWrite={canWrite}
      notice={notice}
      setNotice={setNotice}
      data={data}
      editor={editor}
      recycle={recycle}
    >
      {children}
    </WorkspaceContent>
  )
}

function TaskSidebar({
  actor,
  workspaceId,
  projectId,
  canWrite,
  data,
  editor,
  recycle,
  projectNavigation,
}: ContentProps) {
  return (
    <NarrationTaskList
      preferenceKey={'optisensus:jm:task-days:' + JSON.stringify([actor, workspaceId, projectId])}
      projectNavigation={
        projectNavigation && (
          <ProjectChange.Provider value={editor.beforeProjectChange}>
            <ProjectChangeBusy.Provider value={editor.busy}>{projectNavigation}</ProjectChangeBusy.Provider>
          </ProjectChange.Provider>
        )
      }
      tasks={data.tasks}
      trash={data.trash}
      activeTaskId={editor.currentTask?.id ?? null}
      canWrite={canWrite}
      busy={editor.busy || recycle.recycleBusy}
      trashOpen={recycle.trashOpen}
      pending={recycle.pending}
      onNew={editor.startNew}
      onOpen={editor.openTask}
      onToggleTrash={recycle.toggleTrash}
      onRequestDelete={recycle.requestDelete}
      onRequestRestore={recycle.requestRestore}
      onRequestPurge={recycle.requestPurge}
      onConfirm={recycle.confirmRecycle}
      onCancelConfirm={recycle.cancelConfirm}
    >
      <LibraryManager
        workspaceId={workspaceId}
        projectId={projectId}
        purpose={editor.form.kind}
        disabled={!canWrite || editor.references.locked || editor.busy || data.loading || recycle.recycleBusy}
        libraries={data.libraries}
        defaultLibraryId={data.defaultLibraryId}
        reload={data.reloadLibraries}
      />
    </NarrationTaskList>
  )
}
