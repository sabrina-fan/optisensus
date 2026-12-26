'use client'

import { useState } from 'react'
import { CameraPanel } from './CameraPanel.tsx'
import { ImportChoicePanel } from './ImportChoicePanel.tsx'
import { PanoramaPanel } from './PanoramaPanel.tsx'
import { defaultCameraControl, type CameraControl } from '../../../lib/camera/camera-control.ts'
import styles from './PanoramaLab.module.css'

function LabHeader() {
  return (
    <header className={styles.hero}>
      <p className={styles.eyebrow}>IC-004 · 摄像机与全景图实验室 · 本机合成样例</p>
      <h1 className={styles.title}>镜头位置、视角编辑与全景图浏览</h1>
      <p className={styles.lede}>
        所有图源均为仓库内合成 2:1 全景样例，视角参数仅保存在当前浏览器 localStorage；不连接真实
        COS、模型、付费任务或生产数据库，不发起外网请求。
      </p>
    </header>
  )
}

export function PanoramaLab() {
  const [cameraControl, setCameraControl] = useState<CameraControl>(() => defaultCameraControl())
  return (
    <main className={styles.lab} data-testid="panorama-lab">
      <LabHeader />
      <PanoramaPanel />
      <CameraPanel control={cameraControl} onChange={setCameraControl} />
      <ImportChoicePanel />
      <footer className={styles.footer} data-testid="panorama-lab-footer">
        IC-004 本地验收：全景视角按图源持久化并可导出/回读；非法参数在写入前被拒绝，不覆盖旧记录；
        替换图源不污染原视角；原版真实模型对镜头参数的响应未在本机验证。
      </footer>
    </main>
  )
}
