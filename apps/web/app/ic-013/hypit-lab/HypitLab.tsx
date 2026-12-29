'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { CompileSection, OutcomeView } from './CompileSection.tsx'
import { ExportSection } from './ExportSection.tsx'
import { LicenseSection } from './LicenseSection.tsx'
import { MediaSection } from './MediaSection.tsx'
import { PreviewSection } from './PreviewSection.tsx'
import { SourceSection } from './SourceSection.tsx'
import { useCompileLab } from './use-compile-lab.ts'
import styles from './HypitLab.module.css'

function LabHeader() {
  return (
    <div className={styles.heading}>
      <div>
        <h1>Hypit 编译与预览</h1>
        <span>本机合成样例 · 内部验证，未放行</span>
      </div>
      <nav aria-label="实验室工具">
        <a href="#source">来源导入</a>
        <a href="#media">媒体检查</a>
        <a href="#license">许可与诊断</a>
      </nav>
    </div>
  )
}

function LabVersion() {
  return (
    <div
      className={styles.versionBar}
      data-testid="hypit-version"
      data-clean-room="true"
      data-compat="@hypit/hypit 0.3.8"
    >
      <span>洁净室兼容预览 · 不含 Hypit 源码</span>
      <span>兼容目标 @hypit/hypit 0.3.8 CLI surface</span>
      <span>内部单组织验证 · 未放行</span>
      <span>合成输入 / 临时目录 / 本机 Chromium · 无真实 COS、模型或付费任务</span>
    </div>
  )
}

export function HypitLab() {
  const lab = useCompileLab()
  return (
    <main className={styles.lab} data-testid="hypit-lab" data-hydrated="true">
      <WorkspaceLayout
        variant="editor"
        label="预览与清单导出"
        navigation={<LabHeader />}
        tools={{
          label: '编译预检',
          children: (
            <CompileSection
              scenario={lab.scenario}
              state={lab.state}
              onScenario={lab.chooseScenario}
              onCompile={() => void lab.compile()}
            />
          ),
        }}
      >
        <PreviewSection state={lab.state} frame={lab.frame} onFrameChange={lab.setFrame} />
        <ExportSection
          state={lab.state}
          exportState={lab.exportState}
          onExport={() => void lab.exportPackage()}
        />
      </WorkspaceLayout>
      <OutcomeView state={lab.state} />
      <SourceSection />
      <MediaSection />
      <LicenseSection />
      <LabVersion />
      <p className={styles.footer} data-testid="hypit-footer">
        仅在浏览器预览和导出清单。校验失败时不发布残片。
      </p>
    </main>
  )
}
