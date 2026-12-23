// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render } from '@testing-library/react'
import { screen } from '@testing-library/dom'
import { userEvent } from '@testing-library/user-event'
import { createElement, useState } from 'react'
import { afterEach, expect, test } from 'vitest'

afterEach(cleanup)

// 最小测试夹具，确认 React 状态、可访问名称、键盘事件和 DOM 断言能协同工作。
function Toggle() {
  const [active, setActive] = useState(false)
  return createElement('button', { 'aria-pressed': active, onClick: () => setActive(!active) }, '切换')
}

test('键盘可切换按钮的选中状态', async () => {
  const user = userEvent.setup()
  render(createElement(Toggle))
  const button = screen.getByRole('button', { name: '切换', pressed: false })
  await user.tab()
  expect(button).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(button).toHaveAttribute('aria-pressed', 'true')
})
