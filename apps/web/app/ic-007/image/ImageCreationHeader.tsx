import styles from './ImageCreation.module.css'

export function ImageCreationHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-007 · 无限画布 AI 图片创作</p>
      <h1>按提示词、参考图、比例与数量生成并归档图片</h1>
      <p className={styles.lede}>
        仅开通无限画布即可使用：保留提示词与参考图，选择比例和 1–10
        张数量，经统一模型网关派发；核对实际返回张数、素材归档与积分用量，失败可恢复与重试。
      </p>
    </header>
  )
}
