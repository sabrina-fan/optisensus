'use client'

import { actorEndpoint } from './ue-loader.ts'
import { usePersistentDocument } from './use-persistent-document.ts'
import { CanvasPanel } from './CanvasPanel.tsx'
import { StageDialog } from './StageDialog.tsx'
import type { DirectorLabController } from './use-director-lab.ts'
import { useDirectorLab } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

function LabHeader({ controller }: { controller: DirectorLabController }) {
  const { project } = controller
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-005 · 三维导演台 · 本机合成样例</p>
      <h1 className={styles.title}>角色、模型、机位取景与画布写回</h1>
      <p className={styles.lede}>
        从可编辑画布加载 UE 骨骼人偶或本机 FBX、OBJ 模型，调整机位后单张或批量取景。PNG
        校验通过后写回画布图片节点，并保留导演台版本、机位与素材来源。模型加载失败时不产生失效图片。本机解析，不调用云端模型、COS
        或付费任务。
      </p>
      <div
        className={styles.versionBar}
        data-testid="director-version"
        data-revision={project.revision}
        data-schema={project.schema}
        data-restored={controller.restored ? 'true' : 'false'}
        data-hydrated={controller.hydrated ? 'true' : 'false'}
      >
        <span>
          导演台工程 <strong>v{project.revision}</strong>
        </span>
        <span>
          {project.schema} · 工程版本 v{project.version}
        </span>
        <span>{controller.restored ? '已恢复本机保存版本' : '本机初始版本'}</span>
        <span>
          {project.assets.length} 素材 · {project.objects.length} 场景对象 · {project.cameras.length} 机位
        </span>
      </div>
    </header>
  )
}

function LabNotices({ controller }: { controller: DirectorLabController }) {
  return (
    <>
      {controller.storageWarning !== null && (
        <p className={styles.warning} data-testid="storage-warning">
          {controller.storageWarning}
        </p>
      )}
      {controller.actionError !== null && (
        <p className={styles.warning} data-testid="action-error">
          {controller.actionError}
        </p>
      )}
    </>
  )
}

export function DirectorLab() {
  const persistent = usePersistentDocument()
  const query = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search)
  const workspace = query.get('workspaceId'),
    canvas = query.get('canvasId')
  const controller = useDirectorLab(persistent, workspace && canvas ? actorEndpoint(workspace, canvas) : '')
  return (
    <main
      className={styles.lab}
      data-testid="director-lab"
      data-hydrated={controller.hydrated ? 'true' : 'false'}
      data-restored={controller.restored ? 'true' : 'false'}
    >
      <LabHeader controller={controller} />
      <LabNotices controller={controller} />
      <CanvasPanel controller={controller} />
      {controller.stageOpen && <StageDialog controller={controller} />}
      <footer className={styles.footer} data-testid="director-footer">
        本页仅用于 IC-005 本机验收：工程与截图元数据保存在本机
        localStorage（optisensus:ic-005:director-lab:v1），重开恢复并识别导演台与模型版本；本地模型文件不持久化，重开需重新导入。模型加载失败会阻止取景写回，不产生失效图片节点。
      </footer>
    </main>
  )
}
