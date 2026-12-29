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
    <div className={styles.heading}>
      <div>
        <h1>渲染配方预检</h1>
        <span>本机合成样例 · 仅检查，不执行渲染</span>
      </div>
      <nav aria-label="实验室工具">
        <a href="#license">引擎许可</a>
        <a href="#ast">AST 检查</a>
        <a href="#sandbox">沙箱策略</a>
      </nav>
    </div>
  )
}

function LabVersion() {
  return (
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
      <RecipePreflightSection approvals={approvals} />
      <LicenseGateSection
        approvals={approvals}
        injected={injected}
        onToggle={() => setInjected((value) => !value)}
      />
      <AstGuardSection />
      <SandboxPolicySection />
      <LabVersion />
      <p className={styles.footer} data-testid="render-footer">
        本页不运行未获许可或付费引擎，不使用真实素材和生产凭据。
      </p>
    </main>
  )
}
