import styles from './ImageCreation.module.css'

export function ImageCreationHeader() {
  return (
    <header className={styles.header}>
      <h1>AI 图片创作</h1>
      <a className={styles.back} href="/workbench">
        返回工作空间
      </a>
    </header>
  )
}
