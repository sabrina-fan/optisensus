'use client'

import { useState } from 'react'
import { CameraPanel } from './CameraPanel.tsx'
import { ImportChoicePanel } from './ImportChoicePanel.tsx'
import { PanoramaPanel } from './PanoramaPanel.tsx'
import { defaultCameraControl, type CameraControl } from '../../../lib/camera/camera-control.ts'
import styles from './PanoramaLab.module.css'

export function PanoramaLab() {
  const [cameraControl, setCameraControl] = useState<CameraControl>(() => defaultCameraControl())
  return (
    <main className={styles.lab} data-testid="panorama-lab">
      <PanoramaPanel />
      <CameraPanel control={cameraControl} onChange={setCameraControl} />
      <ImportChoicePanel />
      <p className={styles.footer} data-testid="panorama-lab-footer">
        视角按图源保存在本机浏览器。仅使用合成样例，未连接真实模型或付费服务。
      </p>
    </main>
  )
}
