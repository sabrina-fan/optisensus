'use client'

import { CompileSection } from './CompileSection.tsx'
import { ExportSection } from './ExportSection.tsx'
import { LicenseSection } from './LicenseSection.tsx'
import { MediaSection } from './MediaSection.tsx'
import { PreviewSection } from './PreviewSection.tsx'
import { SourceSection } from './SourceSection.tsx'
import { useCompileLab } from './use-compile-lab.ts'
import styles from './HypitLab.module.css'

function LabHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-013 · Hypit 导入、媒体检查与编译导出 · 本机合成样例</p>
      <h1 className={styles.title}>Hypit 来源导入、SVML/SVS/SVRun 编译与中文字体预览</h1>
      <p className={styles.lede}>
        演示本人上传与允许链接导入及拒绝策略，解析合成 MP4 媒体与 0.750 秒命中原命令帧 19 的差异，编译合成
        SVML、SVS 与 SVRun 并校验重复轨道槽位门禁。仅使用仓库内合成素材与本机浏览器；Linux Chromium
        渲染、FFmpeg 成片与 ZIP 导出由 API/CLI 引擎在行为测试与干净容器中验证。
      </p>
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
    </header>
  )
}

export function HypitLab() {
  const lab = useCompileLab()
  return (
    <main className={styles.lab} data-testid="hypit-lab" data-hydrated="true">
      <LabHeader />
      <SourceSection />
      <MediaSection />
      <CompileSection
        scenario={lab.scenario}
        state={lab.state}
        onScenario={lab.chooseScenario}
        onCompile={() => void lab.compile()}
      />
      <PreviewSection state={lab.state} frame={lab.frame} onFrameChange={lab.setFrame} />
      <ExportSection
        state={lab.state}
        exportState={lab.exportState}
        onExport={() => void lab.exportPackage()}
      />
      <LicenseSection />
      <footer className={styles.footer} data-testid="hypit-footer">
        本页仅用于 IC-013 本机验收：失败时返回诊断且不发布残片；不提交、不推送、不部署、不创建 PR，不连接真实
        COS、模型、付费任务或生产库。
      </footer>
    </main>
  )
}
