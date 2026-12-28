'use client'
import { createContext, useContext, type ReactNode } from 'react'

// 协议由服务端部署指定，不能由用户或某条金额缺失的回执触发降级。
const CurrencyContext = createContext(true)
export function JmMoney({ cny, children }: { cny: boolean; children: ReactNode }) {
  return <CurrencyContext.Provider value={cny}>{children}</CurrencyContext.Provider>
}
export function useJmCny() {
  return useContext(CurrencyContext)
}
