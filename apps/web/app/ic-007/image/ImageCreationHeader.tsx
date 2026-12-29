import styles from './ImageCreation.module.css'

export function ImageCreationHeader({ children }: { children: React.ReactNode }) {
  return (
    <header className={styles.header}>
      <h1>图片创作</h1>
      {children}
      <a className={styles.back} href="/workbench">
        工作空间总览
      </a>
    </header>
  )
}
