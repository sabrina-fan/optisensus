import styles from './roles.module.css'

export function MemberIdentity({ userId, name }: { userId: string; name: unknown }) {
  const displayName = typeof name === 'string' ? name.trim() : ''
  return (
    <span className={styles.identity}>
      {displayName && <strong>{displayName}</strong>}
      <code>{userId}</code>
    </span>
  )
}
