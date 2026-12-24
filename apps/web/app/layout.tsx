import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import '@optisensus/ui/tokens.css'
import '@optisensus/ui/styles.css'
import './globals.css'
import { ThemeProvider } from '@optisensus/ui'
import { themeInitScript } from '@optisensus/ui/theme'

export const metadata: Metadata = {
  title: 'Optisensus · 服务状态',
  description: '从 Next.js 页面经 NestJS + Fastify 业务 API 检查独立中台就绪状态。',
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
