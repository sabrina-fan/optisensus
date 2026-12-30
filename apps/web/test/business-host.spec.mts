import { expect, test } from '@playwright/test'
import { bundle, context, exampleHtml, serve, serveHost } from './business-host-support.mts'

test('SH-001 正式守卫在重新聚焦时识别换号并阻止旧页面写入', async ({ page }) => {
  const state = await serve(page, await bundle(['shared']))
  await page.evaluate(async ({ actor, detail }) => {
    const url = '/shared.js'
    const { accessGuard } = (await import(url)) as typeof import('../lib/business-api/shared.ts')
    const original = window.fetch
    const release = accessGuard.installAccessGuard(original.bind(window), actor, detail, (loss: string) => {
      document.body.textContent = loss
    })
    window.addEventListener('pagehide', release)
  }, context('ic'))
  await expect.poll(() => state.calls).toContain('/api/workbench/workspaces/w/workbenches/ic/projects')
  state.id = 'another'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('body')).toHaveText('changed')
  expect(
    await page.evaluate(() =>
      fetch('/api/workbench', { method: 'POST' }).catch((error: unknown) =>
        error instanceof DOMException ? error.name : 'unexpected',
      ),
    ),
  ).toBe('AbortError')
  expect(state.blocked).toEqual([])
})

test('SH-001 重绑时丢弃旧回执，卸载后恢复原 fetch', async ({ page }) => {
  const state = await serveHost(page)
  const result = await page.evaluate(async (scope) => {
    const url = '/host.js'
    const bindBusinessHost = window.__bindBusinessHost
    const original = window.fetch
    const render = (value: string) => {
      document.body.textContent = value
    }
    const bind = () => bindBusinessHost({ ...scope, clear: () => render(''), onLoss: render })
    const first = bind()
    function deferred<T>() {
      let resolve: (value: T) => void = () => {}
      const promise = new Promise<T>((done) => {
        resolve = done
      })
      return { promise, resolve }
    }
    const started = deferred<void>()
    const pending = deferred<string>()
    const old = first.run(() => {
      started.resolve()
      return pending.promise
    }, render)
    await started.promise
    render('旧内容')
    const other = (await import(url + '?second')) as typeof import('../lib/business-api/host.ts')
    const second = other.bindBusinessHost({ ...scope, clear: () => render(''), onLoss: render })
    const cleared = document.body.textContent
    await second.run(async () => '当前项目', render)
    pending.resolve('迟到回执')
    await old
    first.release()
    const current = document.body.textContent
    window.dispatchEvent(new Event('pagehide'))
    second.release()
    return { cleared, current, restored: original === window.fetch, closed: second.signal.aborted }
  }, context('jm'))
  expect(result).toEqual({ cleared: '', current: '当前项目', restored: true, closed: true })
  await expect(page.locator('body')).toBeEmpty()
  expect(state.blocked).toEqual([])
})

for (const [kind, expected, endpoint] of [
  ['ic', '画布项目 1 个', 'ic/projects'],
  ['cy', '剪辑修订 0 版', 'cy/projects/p/editor'],
  ['jm', '口播任务 0 个', 'jm/projects/p/jm/tasks'],
] as const) {
  test('SH-001 独立示范只读当前账号和项目，换号清空 ' + kind, async ({ page }, info) => {
    const html = exampleHtml().replace(
      />\s*null\s*<\/script>/u,
      () => '>' + JSON.stringify(context(kind)) + '</script>',
    )
    const scripts = await bundle(['shared', 'ic', 'cy', 'jm', 'host'])
    const state = await serve(page, scripts, html)
    const result = page.getByRole('status')
    await expect(result).toContainText(expected)
    await expect(result).toContainText('样例用户')
    expect(state.calls).toContain('/api/workbench/workspaces/w/workbenches/' + endpoint)
    if (kind === 'jm') await page.screenshot({ path: info.outputPath('example.png') })
    state.id = 'another'
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(result).toHaveText('访问已变化，请重新打开工作台。')
    expect(await page.content()).not.toContain('春日手记')
    expect(state.blocked).toEqual([])
  })
}

test('SH-001 读取或渲染异常后清除项目并允许重新绑定', async ({ page }) => {
  const state = await serveHost(page)
  const errors = await page.evaluate(async (scope) => {
    const bindBusinessHost = window.__bindBusinessHost
    const original = window.fetch
    const outcomes = []
    for (const stage of ['read', 'render']) {
      const host = bindBusinessHost({
        ...scope,
        clear: () => document.body.replaceChildren(),
        onLoss: () => {},
      })
      document.body.textContent = '旧数据'
      try {
        await host.run(
          async () => {
            if (stage === 'read') throw new Error(stage)
            return stage
          },
          () => {
            throw new Error(stage)
          },
        )
      } catch (error) {
        outcomes.push([
          error instanceof Error && error.message,
          document.body.textContent,
          window.fetch === original,
        ])
      }
    }
    return outcomes
  }, context('jm'))
  expect(errors).toEqual([
    ['read', '', true],
    ['render', '', true],
  ])
  expect(state.blocked).toEqual([])
})

test('SH-001 读取期间项目权限变化时不展示回执', async ({ page }) => {
  const state = await serveHost(page)
  const result = await page.evaluate(async (scope) => {
    const bindBusinessHost = window.__bindBusinessHost
    const seen: string[] = []
    const host = bindBusinessHost({
      ...scope,
      clear: () => document.body.replaceChildren(),
      onLoss: (reason) => seen.push(reason),
    })
    await host.run(
      async () => {
        await fetch('/simulate-revocation')
        return '过期数据'
      },
      (value) => seen.push(value),
    )
    return seen
  }, context('cy'))
  expect(result).toEqual(['permissions'])
  expect(state.blocked).toEqual([])
})

test('SH-001 即梦项目单独被拒时释放口播绑定', async ({ page }) => {
  const state = await serveHost(page, ['host', 'jm'])
  await page.route(
    'http://127.0.0.1/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks',
    (route) => route.fulfill({ status: 403, json: { code: 'PROJECT_FORBIDDEN' } }),
  )
  const result = await page.evaluate(async (scope) => {
    const jm = '/jm.js'
    const bindBusinessHost = window.__bindBusinessHost
    const { narration } = (await import(jm)) as typeof import('../lib/business-api/jm.ts')
    const original = window.fetch
    const events: string[] = []
    const host = bindBusinessHost({
      ...scope,
      clear: () => events.push('clear'),
      onLoss: (loss) => events.push(loss),
    })
    await host.run(narration.createNarrationApi('w', 'p').list, () => events.push('render'))
    return { events, restored: window.fetch === original }
  }, context('jm'))
  expect(result).toEqual({ events: ['clear', 'denied'], restored: true })
  expect(state.blocked).toEqual([])
})

test('SH-001 同一渲染目标后发先至时只展示最新结果，旧失败不清空页面', async ({ page }) => {
  const state = await serveHost(page)
  const result = await page.evaluate(async (scope) => {
    const bindBusinessHost = window.__bindBusinessHost
    const seen: number[] = []
    const render = (value: number) => {
      seen.push(value)
      document.body.textContent = String(value)
    }
    const host = bindBusinessHost({
      ...scope,
      clear: () => document.body.replaceChildren(),
      onLoss: () => {},
    })
    let latest = Promise.resolve()
    await host.run(async () => {
      latest = host.run(async () => 2, render)
      await latest
      return 1
    }, render)
    await latest
    const first = [...seen]
    await host
      .run(async () => {
        latest = host.run(async () => 4, render)
        await latest
        throw new Error('过期读取失败')
      }, render)
      .catch(() => seen.push(-1))
    await latest
    return { first, seen, active: !host.signal.aborted }
  }, context('jm'))
  expect(result.first).toEqual([2])
  expect(result.seen).toEqual([2, 4])
  expect(result.active).toBe(true)
  await expect(page.locator('body')).toHaveText('4')
  expect(state.blocked).toEqual([])
})

test('SH-001 独立回调并发读取与写入，各收到自己的回执，版本冲突不重发', async ({ page }) => {
  const state = await serveHost(page, ['host', 'jm', 'contract'])
  state.canWrite = true
  const writes: unknown[] = []
  await page.route(
    'http://127.0.0.1/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks/t/restore',
    (route) => {
      writes.push([route.request().method(), route.request().postDataJSON()])
      return route.fulfill({ status: 409, json: { code: 'JM_TASK_CONFLICT', message: '任务已变化' } })
    },
  )
  const result = await page.evaluate(
    async (scope) => {
      const jm = '/jm.js'
      const contract = '/contract.js'
      const bindBusinessHost = window.__bindBusinessHost
      const { narration, recycle } = (await import(jm)) as typeof import('../lib/business-api/jm.ts')
      const { runBusinessCall } = (await import(contract)) as typeof import('../lib/business-api/contract.ts')
      const host = bindBusinessHost({ ...scope, clear: () => {}, onLoss: () => {} })
      const project = narration.createNarrationApi('w', 'p')
      async function checked(read: () => Promise<string>) {
        let result: string | undefined
        await host.run(read, (value) => {
          result = value
        })
        host.signal.throwIfAborted()
        return result
      }
      return Promise.all([
        checked(async () => '任务数 ' + (await project.list()).length),
        checked(async () => {
          const outcome = await runBusinessCall(() => recycle.restoreNarrationTask('w', 'p', 't', 3))
          return outcome.ok ? '已恢复' : outcome.error.kind
        }),
      ])
    },
    context('jm', true),
  )
  expect(result).toEqual(['任务数 0', 'version-conflict'])
  expect(writes).toEqual([['POST', { expectedVersion: 3 }]])
  expect(state.blocked).toEqual([])
})

test('SH-001 旧调用及时结束，迟到的正式失权响应仍清空新内容', async ({ page }) => {
  test.setTimeout(10000)
  const state = await serveHost(page)
  await page.route('http://127.0.0.1/api/workbench/workspaces/w/workbenches/cy/projects/p/editor', (route) =>
    route.fulfill({ status: 401 }),
  )
  const result = await page.evaluate(async (scope) => {
    const bindBusinessHost = window.__bindBusinessHost
    const events: string[] = []
    const render = (value: string) => events.push(value)
    const host = bindBusinessHost({
      ...scope,
      clear: () => events.push('clear'),
      onLoss: render,
    })
    let resume = () => {}
    const gate = new Promise<void>((resolve) => {
      resume = resolve
    })
    let latest = Promise.resolve()
    const old = host.run(async () => {
      latest = host.run(async () => '当前', render)
      await gate
      await fetch('/api/workbench/workspaces/w/workbenches/cy/projects/p/editor')
      return '已过期'
    }, render)
    await old
    await latest
    const released = new Promise<void>((resolve) => {
      host.signal.addEventListener('abort', () => resolve(), { once: true })
    })
    resume()
    await released
    return events
  }, context('cy'))
  expect(result).toEqual(['当前', 'clear', 'expired'])
  expect(state.blocked).toEqual([])
})

test('SH-001 显式目标只采用最新读取并结束旧等待', async ({ page }) => {
  const state = await serveHost(page)
  const result = await page.evaluate(async (scope) => {
    const bindBusinessHost = window.__bindBusinessHost
    const target = document.createElement('output')
    document.body.append(target)
    const host = bindBusinessHost({
      ...scope,
      clear: () => target.replaceChildren(),
      onLoss: () => {},
    })
    let started = () => {}
    const begun = new Promise<void>((resolve) => {
      started = resolve
    })
    const old = host.run(
      async () => {
        started()
        await new Promise<void>(() => {})
        return 'old'
      },
      () => {
        target.textContent = 'old'
      },
      target,
    )
    await begun
    await host.run(
      async () => 'new',
      () => {
        target.textContent = 'new'
      },
      target,
    )
    const retired = await Promise.race([
      old.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100)),
    ])
    return { retired, text: target.textContent }
  }, context('jm'))
  expect(result).toEqual({ retired: true, text: 'new' })
  expect(state.blocked).toEqual([])
})

test('SH-001 不同显式目标继续并行', async ({ page }) => {
  const state = await serveHost(page)
  const result = await page.evaluate(async (scope) => {
    const bindBusinessHost = window.__bindBusinessHost
    const left = document.createElement('output')
    const right = document.createElement('output')
    document.body.append(left, right)
    const host = bindBusinessHost({
      ...scope,
      clear: () => document.body.replaceChildren(),
      onLoss: () => {},
    })
    let started = () => {}
    const begun = new Promise<void>((resolve) => {
      started = resolve
    })
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const leftRun = host.run(
      async () => {
        started()
        await gate
        return 'L'
      },
      (value) => {
        left.textContent = value
      },
      left,
    )
    await begun
    await host.run(
      async () => 'R',
      (value) => {
        right.textContent = value
      },
      right,
    )
    const rightBefore = right.textContent
    release()
    await leftRun
    return { left: left.textContent, right: right.textContent, rightBefore }
  }, context('jm'))
  expect(result).toEqual({ left: 'L', right: 'R', rightBefore: 'R' })
  expect(state.blocked).toEqual([])
})
