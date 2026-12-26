'use client'

import {
  APERTURES,
  CAMERA_PROFILES,
  FOCAL_LENGTHS,
  LENS_PROFILES,
  apertureMeta,
  applyCameraPrompt,
  cameraProfile,
  cycleCameraControl,
  focalLengthMeta,
  lensProfile,
  setCameraEnabled,
  type CameraControl,
} from '../../../lib/camera/camera-control.ts'
import styles from './PanoramaLab.module.css'

const SYNTHETIC_SUBJECT_PROMPT = '合成主体：黄昏湖畔场景'

type CameraPanelProps = { control: CameraControl; onChange: (next: CameraControl) => void }

type CameraCard = {
  key: string
  label: string
  value: string
  valueTestId: string
  position: string
  description: string
  useCase: string
  prevTestId: string
  nextTestId: string
  onPrev: () => void
  onNext: () => void
}

function cameraCard(control: CameraControl, onChange: (next: CameraControl) => void): CameraCard {
  const profile = cameraProfile(control)
  const index = CAMERA_PROFILES.findIndex((item) => item.id === profile.id) + 1
  return {
    key: 'camera',
    label: '机身',
    value: profile.label,
    valueTestId: 'camera-value',
    position: `${index} / ${CAMERA_PROFILES.length}`,
    description: `${profile.zhName} · ${profile.description}`,
    useCase: profile.useCase,
    prevTestId: 'camera-prev',
    nextTestId: 'camera-next',
    onPrev: () => onChange(cycleCameraControl(control, 'camera', -1)),
    onNext: () => onChange(cycleCameraControl(control, 'camera', 1)),
  }
}

function lensCard(control: CameraControl, onChange: (next: CameraControl) => void): CameraCard {
  const profile = lensProfile(control)
  const index = LENS_PROFILES.findIndex((item) => item.id === profile.id) + 1
  return {
    key: 'lens',
    label: '镜头',
    value: profile.label,
    valueTestId: 'lens-value',
    position: `${index} / ${LENS_PROFILES.length}`,
    description: `${profile.zhName} · ${profile.description}`,
    useCase: profile.useCase,
    prevTestId: 'lens-prev',
    nextTestId: 'lens-next',
    onPrev: () => onChange(cycleCameraControl(control, 'lens', -1)),
    onNext: () => onChange(cycleCameraControl(control, 'lens', 1)),
  }
}

function focalCard(control: CameraControl, onChange: (next: CameraControl) => void): CameraCard {
  const meta = focalLengthMeta(control.focalLength)
  const index = FOCAL_LENGTHS.indexOf(control.focalLength) + 1
  return {
    key: 'focal',
    label: '焦距',
    value: `${control.focalLength}mm`,
    valueTestId: 'focal-value',
    position: `${index} / ${FOCAL_LENGTHS.length}`,
    description: `${meta?.classification ?? ''} · ${meta?.zhName ?? '未知'} · ${meta?.perspective ?? ''}`,
    useCase: meta?.useCase ?? '',
    prevTestId: 'focal-prev',
    nextTestId: 'focal-next',
    onPrev: () => onChange(cycleCameraControl(control, 'focalLength', -1)),
    onNext: () => onChange(cycleCameraControl(control, 'focalLength', 1)),
  }
}

function apertureCard(control: CameraControl, onChange: (next: CameraControl) => void): CameraCard {
  const meta = apertureMeta(control.aperture)
  const index = APERTURES.indexOf(control.aperture) + 1
  return {
    key: 'aperture',
    label: '光圈',
    value: `f/${control.aperture}`,
    valueTestId: 'aperture-value',
    position: `${index} / ${APERTURES.length}`,
    description: `${meta?.zhName ?? '未知'} · ${meta?.description ?? ''}`,
    useCase: meta?.depthOfField ?? '',
    prevTestId: 'aperture-prev',
    nextTestId: 'aperture-next',
    onPrev: () => onChange(cycleCameraControl(control, 'aperture', -1)),
    onNext: () => onChange(cycleCameraControl(control, 'aperture', 1)),
  }
}

function CameraFieldCard(props: { card: CameraCard }) {
  const card = props.card
  return (
    <article className={styles.cameraCard} data-testid={`camera-card-${card.key}`}>
      <div className={styles.cameraCardTop}>
        <span className={styles.fieldLabel}>{card.label}</span>
        <span className={styles.positionBadge}>{card.position}</span>
      </div>
      <div className={styles.cameraValueRow}>
        <button
          type="button"
          className={styles.stepButton}
          data-testid={card.prevTestId}
          aria-label={`${card.label}上一档`}
          onClick={card.onPrev}
        >
          ‹
        </button>
        <strong className={styles.cameraValue} data-testid={card.valueTestId}>
          {card.value}
        </strong>
        <button
          type="button"
          className={styles.stepButton}
          data-testid={card.nextTestId}
          aria-label={`${card.label}下一档`}
          onClick={card.onNext}
        >
          ›
        </button>
      </div>
      <p className={styles.cameraDescription} data-testid={`${card.key}-description`}>
        {card.description}
      </p>
      <p className={styles.cameraUseCase}>适用：{card.useCase}</p>
    </article>
  )
}

export function CameraPanel(props: CameraPanelProps) {
  const control = props.control
  const cards = [
    cameraCard(control, props.onChange),
    lensCard(control, props.onChange),
    focalCard(control, props.onChange),
    apertureCard(control, props.onChange),
  ]
  const prompt = applyCameraPrompt(SYNTHETIC_SUBJECT_PROMPT, control)
  return (
    <section
      className={styles.panel}
      data-testid="camera-panel"
      data-enabled={control.enabled ? 'true' : 'false'}
      data-camera={control.camera}
      data-lens={control.lens}
      data-focal={control.focalLength}
      data-aperture={control.aperture}
    >
      <div className={styles.panelHeader}>
        <div>
          <p className={styles.step}>STEP 02 · CAMERA CONTROL</p>
          <h2 className={styles.panelTitle}>摄像机位置与镜头视角参数</h2>
        </div>
        <label className={styles.switch}>
          <input
            type="checkbox"
            data-testid="camera-enabled"
            checked={control.enabled}
            onChange={(event) => props.onChange(setCameraEnabled(control, event.target.checked))}
          />
          <span>{control.enabled ? '已开启 · 参数附加到提示词' : '已关闭 · 仅保留主体提示词'}</span>
        </label>
      </div>
      <p className={styles.panelHint}>
        编辑机身、镜头、焦距与光圈；开启后参数仅描述虚拟摄像机与镜头语言，明确不把摄影器材加入画面。
        原版真实模型对镜头参数的响应尚未在本机验证。
      </p>
      <div className={styles.cameraGrid}>
        {cards.map((card) => (
          <CameraFieldCard key={card.key} card={card} />
        ))}
      </div>
      <div className={styles.promptBox}>
        <div className={styles.promptHeader}>
          <span>合成主体提示词 + 摄像机参数</span>
          <span className={styles.promptBadge}>{control.enabled ? 'ACTIVE' : 'STANDBY'}</span>
        </div>
        <div data-testid="camera-prompt">
          <pre>{prompt}</pre>
          {control.enabled && <small>机身显示名：{cameraProfile(control).label}</small>}
        </div>
      </div>
    </section>
  )
}
