// 7 지도 핀 톡톡(발표용 연출): 처음 보이는 화면 안쪽 핀 몇 개만 가운데에서 가까운 순으로 차례로 튀어나오고, 나머지는 그 뒤에 한꺼번에 나온다.
// 핀은 카카오 지도 위 DOM 덮개라 그려진 뒤 클래스(.bm-pop, styles/fx.css)와 지연 시간만 붙인다. 움직임 줄이기에서는 아무것도 하지 않는다.
import { prefersCalm } from './viewPrefs'

/** 차례로 나오는 핀 수 */
export const PIN_POP_MAX = 12
/** 핀 사이 간격(ms) */
export const PIN_POP_GAP_MS = 80
/** 핀 하나가 튀어나오는 시간(ms). CSS(.bm-pop)와 같은 값 */
export const PIN_POP_MS = 700
/** 다른 탭에서 지도로 돌아왔을 때 화면 전환이 끝나기를 기다리는 시간(ms) */
export const PIN_POP_REENTER_MS = 450

/**
 * 핀마다 몇 번째로 나올지 정한다. 화면(w×h) 안에 있는 핀 가운데 중심에서 가까운 max개가 0, 1, 2… 순서를 받고,
 * 나머지(화면 밖·max개를 넘는 핀)는 모두 그다음 번호 하나를 같이 받는다(한꺼번에).
 */
export function popOrder(pts: { x: number; y: number }[], w: number, h: number, max = PIN_POP_MAX): number[] {
  const inView = pts
    .map((p, i) => ({ i, d: Math.hypot(p.x - w / 2, p.y - h / 2), ok: p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h }))
    .filter((p) => p.ok)
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, max)
  const out = pts.map(() => inView.length)
  inView.forEach((p, n) => {
    out[p.i] = n
  })
  return out
}

/** 연출이 모두 끝나는 데 걸리는 시간(ms) */
export const pinPopTotalMs = (max = PIN_POP_MAX) => max * PIN_POP_GAP_MS + PIN_POP_MS

/**
 * root 안의 핀·묶음에 튀어나오는 효과를 붙인다. startAt(performance.now 기준)에 첫 핀이 나온다.
 * 연출 도중 핀이 다시 그려져도 같은 startAt으로 다시 부르면 이어서 보인다(지난 만큼 건너뛴다).
 */
export function applyPinPop(root: HTMLElement, startAt: number, now = performance.now()): number {
  if (prefersCalm()) return 0
  const els = Array.from(root.querySelectorAll<HTMLElement>('.bm-pin, .bm-cluster'))
  if (els.length === 0) return 0
  const box = root.getBoundingClientRect()
  const order = popOrder(
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }
    }),
    box.width,
    box.height,
  )
  els.forEach((el, i) => {
    el.classList.remove('bm-fade-in', 'bm-pop')
    el.style.animationDelay = `${Math.round(order[i] * PIN_POP_GAP_MS + startAt - now)}ms`
  })
  void root.offsetWidth // 이미 붙어 있던 효과를 처음부터 다시 돌리려면 한 번 계산을 거쳐야 한다
  els.forEach((el) => el.classList.add('bm-pop'))
  return els.length
}
