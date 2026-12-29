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
      <details className={styles.small}>
        <summary>许可依据</summary>
        {engine.license.basis} · 证据 {engine.license.evidenceRef}
        {engine.license.approvedVersion ? ` · 批准版本 ${engine.license.approvedVersion}` : ''}
      </details>
    </li>
  )
}

function EnginePanel({ engines }: { engines: readonly PopostEngine[] }) {
  return (
    <section className={styles.panel} data-testid="popost-engines-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>渲染引擎</h2>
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
        {controller.canWrite ? '还没有场景工程。编辑场景后点击「以当前编排创建工程」。' : '暂无场景工程。'}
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
    <section className={styles.panel} id="popost-projects" tabIndex={-1} data-testid="popost-projects-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>我的场景工程</h2>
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
