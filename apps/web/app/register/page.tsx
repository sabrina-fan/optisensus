import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: '注册已关闭 · Optisensus',
  description: '公开注册入口已关闭，账号由管理员分配。',
}

export default function RegisterPage() {
  return (
    <main className="shell">
      <section className="card auth-card" data-testid="register-closed">
        <p className="eyebrow">IDENTITY · 公开注册</p>
        <h1>公开注册已关闭</h1>
        <p className="lede">账号由管理员统一分配，请使用管理员提供的邮箱与初始密码登录后修改密码。</p>
        <p className="auth-links">
          <a href="/login">前往登录</a>
        </p>
      </section>
    </main>
  )
}
