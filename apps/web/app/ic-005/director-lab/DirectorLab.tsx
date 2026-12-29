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
      <h1 className={styles.title}>三维导演台</h1>
      <p className={styles.lede}>本机合成样例 · 调整角色和机位，截图写回画布。模型在本机解析。</p>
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

export function DirectorLab({
  scope,
  workspaceId,
  canvasId,
}: {
  scope: string
  workspaceId: string
  canvasId: string
}) {
  const persistent = usePersistentDocument(scope)
  const controller = useDirectorLab(persistent, actorEndpoint(workspaceId, canvasId))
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
        localStorage（按账号与画布隔离），重开恢复并识别导演台与模型版本；本地模型文件不持久化，重开需重新导入。模型加载失败会阻止取景写回，不产生失效图片节点。
      </footer>
    </main>
  )
}
