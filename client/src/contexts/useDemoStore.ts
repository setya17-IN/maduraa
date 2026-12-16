import { useContext } from 'react'
import { DemoContext, type DemoStoreValue } from './demoContextValue'

export function useDemoStore(): DemoStoreValue
export function useDemoStore(optional: true): DemoStoreValue | undefined
export function useDemoStore(optional = false): DemoStoreValue | undefined {
  const context = useContext(DemoContext)
  if (!context && !optional) {
    throw new Error('useDemoStore harus digunakan di dalam DemoProvider.')
  }
  return context
}
