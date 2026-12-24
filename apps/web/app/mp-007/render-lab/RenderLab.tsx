'use client'

import { useMemo, useState } from 'react'
import { AstGuardSection } from './AstGuardSection.tsx'
import { LicenseGateSection } from './LicenseGateSection.tsx'
import { RecipePreflightSection } from './RecipePreflightSection.tsx'
import { SandboxPolicySection } from './SandboxPolicySection.tsx'
import { LAB_RECIPE_FORMAT, LAB_RECIPE_VERSION } from './recipe-scenarios.ts'
import {
  LAB_SANDBOX_POLICY,
  defaultLabApprovals,
  injectedRemotionApprovals,
  type LabApprovals,
} from './render-lab-model.ts'
import styles from './RenderLab.module.css'

function LabHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>MP-007 · 隔离 Linux 渲染与 Remotion · 本机合成样例</p>
      <h1 className={styles.title}>固定配方预检、许可门禁、AST 白名单与无网沙箱策略</h1>
      <p className={styles.lede}>
        展示固定输入/模板、字体、帧数、音轨、版本校验与拒绝轴，以及 Remotion ENG-RIGHTS
        阻断和可注入批准配置。仅用仓库内合成样例与浏览器演示；实际 Linux 渲染、超时清理与原片不变由 API/CLI
        行为测试和离线容器验证，不连接真实 COS、模型、付费任务或生产库。
      </p>
      <div
        className={styles.versionBar}
        data-testid="render-version"
        data-recipe-format={LAB_RECIPE_FORMAT}
        data-recipe-version={LAB_RECIPE_VERSION}
        data-sandbox-profile={LAB_SANDBOX_POLICY.profile}
        data-clean-room="true"
      >
        <span>
          配方 {LAB_RECIPE_FORMAT} v{LAB_RECIPE_VERSION}
        </span>
        <span>沙箱 {LAB_SANDBOX_POLICY.profile}</span>
        <span>网络 {LAB_SANDBOX_POLICY.network.mode} · 不继承宿主环境</span>
        <span>浏览器仅展示门禁与策略 · executed 恒为 false</span>
      </div>
    </header>
  )
}

function approvalState(injected: boolean, base: LabApprovals): LabApprovals {
  return injected ? injectedRemotionApprovals() : base
}

export function RenderLab() {
  const base = useMemo(() => defaultLabApprovals(), [])
  const [injected, setInjected] = useState(false)
  const approvals = useMemo(() => approvalState(injected, base), [injected, base])
  return (
    <main className={styles.lab} data-testid="render-lab" data-hydrated="true">
      <LabHeader />
      <LicenseGateSection
        approvals={approvals}
        injected={injected}
        onToggle={() => setInjected((value) => !value)}
      />
      <RecipePreflightSection approvals={approvals} />
      <AstGuardSection />
      <SandboxPolicySection />
      <footer className={styles.footer} data-testid="render-footer">
        本页仅用于 MP-007 本机验收：不提交、不推送、不部署、不创建
        PR；不运行未获许可或付费引擎，不对外联网，不读取真实素材或生产凭据。
      </footer>
    </main>
  )
}
