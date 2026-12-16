import { createContext, useContext } from 'react'
import type { PreviewRole } from './previewTypes'

type PreviewContextValue = {
  role: PreviewRole | null
  startPreview: (role: PreviewRole) => void
  endPreview: () => void
}

export const PreviewContext = createContext<PreviewContextValue | undefined>(
  undefined,
)

export function usePreview(): PreviewContextValue
export function usePreview(optional: true): PreviewContextValue | undefined
export function usePreview(optional = false): PreviewContextValue | undefined {
  const context = useContext(PreviewContext)
  if (!context && !optional) {
    throw new Error('usePreview harus digunakan di dalam PreviewProvider.')
  }
  return context
}
