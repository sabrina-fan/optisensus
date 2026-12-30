'use client'

import { usePasswordPair } from '@optisensus/ui'
import { update } from './actions.ts'
import { Submit } from './Submit.tsx'
import styles from './roles.module.css'

export function CreateAccount() {
  const pair = usePasswordPair('account-password', '初始密码')
  return (
    <form
      className={styles.form}
      action={update}
      onReset={pair.clear}
      onSubmit={(event) => {
        if (!pair.matches) event.preventDefault()
      }}
    >
      <input type="hidden" name="action" value="user" />
      <label>
        姓名
        <input name="name" required />
      </label>
      <label>
        邮箱
        <input type="email" autoComplete="username" name="email" required />
      </label>
      {pair.fields}
      <Submit label="创建账号" disabled={!pair.matches} />
    </form>
  )
}
