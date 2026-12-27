'use client'

import { engineBadge, engineSummary } from '../../../../../../lib/popost-model.ts'
import type { PopostEngine, PopostProject } from '../../../../../../lib/popost-types.ts'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

function EngineItem({ engine }: { engine: PopostEngine }) {
  return (
    <li
      className={engine.license.approved ? styles.engineItem : styles.engineBlocked}
      data-testid="popost-engine-item"
      data-engine={engine.engine}
      data-approved={String(engine.license.approved)}
      data-internal-only={String(engine.license.internalOnly)}
    >
      <div className={styles.engineHead}>
        <strong>{engine.label}</strong>
        <span className={engine.license.approved ? styles.badge : styles.badgeDanger}>
          {engineBadge(engine)}
        </span>
      </div>
      <p className={styles.small}>{engineSummary(engine)}</p>
      <p className={styles.small}>
        依据：{engine.license.basis} · 证据 {engine.license.evidenceRef}
        {engine.license.approvedVersion ? ` · 批准版本 ${engine.license.approvedVersion}` : ''}
      </p>
    </li>
  )
}

function EnginePanel({ engines }: { engines: readonly PopostEngine[] }) {
  return (
    <section className={styles.panel} data-testid="popost-engines-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>引擎许可与合规边界</p>
          <h2>渲染引擎</h2>
          <p className={styles.small}>
            自研洁净室引擎默认可用并可对外多租户；内部 Popost 兼容适配保持独立门控，仅单组织内部获批后放行。
          </p>
        </div>
      </div>
      <ul className={styles.engineList} data-testid="popost-engine-list">
        {engines.map((engine) => (
          <EngineItem key={engine.engine} engine={engine} />
        ))}
      </ul>
    </section>
  )
}

function ProjectButton({
  project,
  active,
  controller,
}: {
  project: PopostProject
  active: boolean
  controller: PopostWorkspaceController
}) {
  return (
    <li>
      <button
        type="button"
        className={active ? styles.projectItemActive : styles.projectItem}
        disabled={controller.state.busy}
        data-testid="popost-project-item"
        data-popost-id={project.popostId}
        data-active={String(active)}
        data-latest-version={project.latestVersion}
        onClick={() => void controller.actions.openProject(project.popostId)}
      >
        <span>{project.name}</span>
        <span className={styles.small}>
          v{project.latestVersion} · 更新 {project.updatedAt}
        </span>
      </button>
    </li>
  )
}

function ProjectList({ controller }: { controller: PopostWorkspaceController }) {
  const state = controller.state
  if (state.projects.length === 0) {
    return (
      <p className={styles.empty} data-testid="popost-projects-empty">
        还没有场景工程。在下方编辑场景后点击「以当前编排创建工程」。
      </p>
    )
  }
  return (
    <ul className={styles.projectList} data-testid="popost-project-list">
      {state.projects.map((project) => (
        <ProjectButton
          key={project.popostId}
          project={project}
          active={state.detail?.project.popostId === project.popostId}
          controller={controller}
        />
      ))}
    </ul>
  )
}

function ProjectsPanel({ controller }: { controller: PopostWorkspaceController }) {
  const state = controller.state
  return (
    <section className={styles.panel} data-testid="popost-projects-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>项目级场景工程</p>
          <h2>我的场景工程</h2>
          <p className={styles.small}>
            工程与版本按当前用户隔离，同一工程可迭代版本并保留旧成片摘要；请求标识重放不会重复扣费或重复合成。
          </p>
        </div>
        <button
          type="button"
          className={styles.buttonGhost}
          data-testid="popost-open-refresh-button"
          disabled={state.busy}
          onClick={() => window.location.reload()}
        >
          重新加载
        </button>
      </div>
      {controller.canWrite ? null : (
        <p className={styles.readonlyNote} data-testid="popost-readonly-note">
          当前账号仅有只读权限，可查看工程、场景与成片摘要，不能创建、保存或渲染。
        </p>
      )}
      <ProjectList controller={controller} />
    </section>
  )
}

export function ProjectPanel({ controller }: { controller: PopostWorkspaceController }) {
  return (
    <div className={styles.topGrid}>
      <EnginePanel engines={controller.state.engines} />
      <ProjectsPanel controller={controller} />
    </div>
  )
}
