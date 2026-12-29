import type { Metadata } from 'next'
import { AppShell } from '@optisensus/ui'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { parsePriceHistory, pricesPath } from '../../../lib/model-settings-prices.ts'
import { read, rows } from '../roles/access.ts'
import styles from '../roles/roles.module.css'
import local from './prices.module.css'
import { PriceEditor } from './PriceEditor.tsx'

export const metadata: Metadata = {
  title: '视频估价 · Optisensus',
}

export default async function PricePage({
  searchParams,
}: {
  searchParams: Promise<{ profileKey?: string }>
}) {
  const { profileKey } = await searchParams
  const catalog = await read('/v1/platform/models/admin/profiles')
  const key = typeof profileKey === 'string' && /^[\w.:-]{1,128}$/u.test(profileKey) ? profileKey : ''
  const history =
    catalog && key
      ? parsePriceHistory(await read(pricesPath + '?profileKey=' + encodeURIComponent(key)), key)
      : undefined
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY}>
      <div className={styles.page + ' ' + local.page}>
        <header>
          <h1>视频估价</h1>
          <a href="/admin/roles">返回平台管理</a>
        </header>
        <section>
          <p>
            优先使用供应商报价，包括明确的零元报价。仅在渠道与规格匹配且供应商未报价时使用管理员估价。两者都缺时费用未知，最终以实际账单为准。
          </p>
          {catalog ? (
            <ProfileSearch catalog={catalog} profileKey={key} />
          ) : (
            <p role="alert">模型目录暂不可用，请刷新重试。</p>
          )}
          {catalog && profileKey && !history && (
            <p role="alert">无法读取价格，请确认档案已发布且支持视频生成，或稍后重试。</p>
          )}
        </section>
        {history && (
          <PriceEditor
            key={JSON.stringify([key, history.profileVersion, history.prices.length])}
            history={history}
          />
        )}
      </div>
    </AppShell>
  )
}

function ProfileSearch({
  catalog,
  profileKey: key,
}: {
  catalog: Record<string, unknown>
  profileKey: string
}) {
  const profiles = catalog
    ? rows(catalog.profiles).filter(
        (p) => p.publishedVersion && (p.purpose === 'media.generate' || p.purpose === 'video.generate'),
      )
    : []
  return (
    <form method="get">
      <label>
        档案标识
        <input
          name="profileKey"
          required
          maxLength={128}
          defaultValue={key}
          list="profiles"
          placeholder="选择或输入已发布的视频档案"
        />
      </label>
      <datalist id="profiles">
        {profiles.map((p) => (
          <option key={String(p.profileKey)} value={String(p.profileKey)}>
            {String(p.displayName)}
          </option>
        ))}
      </datalist>
      <button className="os-button os-button--secondary" type="submit">
        查询价格
      </button>
    </form>
  )
}
