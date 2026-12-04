// 첫 화면에 쓰지 않는 조각들: 설정 시트 안의 시연 도구, 크리스마스 모드의 눈·선물 상자.
// 첫 묶음에서 빼고, 앱이 뜬 뒤 한가할 때(App.tsx) 미리 받아 둔다. 크리스마스 모드가 켜져 있으면 홈이 그 즉시 받는다.
import { lazyPreload } from '../lib/lazyPreload'

const demoTools = lazyPreload(() => import('./DemoTools'))
const xmasSnow = lazyPreload(() => import('./XmasSnow'))
const xmasGift = lazyPreload(() => import('./XmasGift'))

export const LazyDemoTools = demoTools.Component
export const LazyXmasSnow = xmasSnow.Component
export const LazyXmasGift = xmasGift.Component

export function preloadXmasHome(): void {
  xmasSnow.preload()
  xmasGift.preload()
}

export function preloadExtras(): void {
  demoTools.preload()
  preloadXmasHome()
}
