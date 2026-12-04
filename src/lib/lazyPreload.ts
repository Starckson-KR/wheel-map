// 첫 화면에 쓰지 않는 화면 조각(시연 도구·크리스마스 눈·선물)을 첫 묶음에서 빼고 따로 내려받는다.
// 앱이 뜬 뒤 한가할 때 preload()로 미리 받아 두면, 실제로 그릴 때는 Suspense를 거치지 않고 바로 그린다(mapChunk.ts와 같은 방식).
// 아직 못 받았으면 그 자리만 잠깐 비워 두고(fallback 없음) 받는 대로 그린다.
import { Suspense, createElement, lazy, useState, type ComponentType } from 'react'

const RETRY_MS = 800

export function lazyPreload<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let pending: Promise<{ default: ComponentType<P> }> | null = null
  let loaded: ComponentType<P> | null = null
  const get = () =>
    (pending ??= load()
      .catch(() => new Promise<void>((r) => setTimeout(r, RETRY_MS)).then(load))
      .then(
        (mod) => {
          loaded = mod.default
          return mod
        },
        (e: unknown) => {
          pending = null
          throw e
        },
      ))
  const Lazy = lazy(get)
  // 어느 쪽으로 그릴지는 처음 한 번만 정한다(중간에 바뀌면 다시 만들어져 상태가 사라진다).
  function Component(props: P) {
    const [C] = useState<ComponentType<P>>(() => loaded ?? Lazy)
    const el = createElement(C, props)
    return C === Lazy ? createElement(Suspense, { fallback: null }, el) : el
  }
  const preload = () => {
    get().catch(() => {})
  }
  return { Component, preload }
}
