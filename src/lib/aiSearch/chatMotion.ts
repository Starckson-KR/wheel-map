// 홈 대화 화면의 움직임 값(열기·닫기·질문 시작). 판단이 들어가는 부분은 여기 순수 함수로 두고 시험한다.
// 화면(ChatScreen·ChatTurnView)은 이 값을 받아 그대로 쓴다. 스프링·곡선은 motionTokens.ts 것을 쓴다.
import type { MotionProps, Transition, Variants } from 'motion/react'
import { EASE_OUT, FADE, FADE_OUT, SPRING } from '../motionTokens'

/** 앱 다른 곳과 같이(11/18 결정, viewPrefs.shouldReduceMotion) 앱 설정 「움직임 줄이기」만 따른다. 켜져 있으면 페이드만. */
export const calmFor = (_osReduce: boolean, appReduce: boolean): boolean => appReduce

// ---------- 열기·닫기: 검색창 자리 ↔ 화면 전체 ----------
export type Box = { left: number; top: number; width: number; height: number }
export type Inset = { top: number; right: number; bottom: number; left: number; round: number }

const r1 = (n: number) => Math.round(n * 10) / 10
const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi)
const MIN_SIDE = 44

/** 검색창 상자(뷰포트 기준)를 화면 안쪽 여백(inset)으로 바꾼다. 상자가 없거나 화면 밖이면 화면 가운데의 알약 자리로 대신한다. */
export function originInset(box: Box | null, vw: number, vh: number): Inset {
  const ok = !!box && box.width > 0 && box.height > 0 && box.left < vw && box.top < vh && box.left + box.width > 0 && box.top + box.height > 0
  const b: Box = ok ? box! : { left: 16, top: vh * 0.36, width: Math.max(vw - 32, MIN_SIDE), height: 60 }
  const w = clamp(b.width, MIN_SIDE, vw)
  const h = clamp(b.height, MIN_SIDE, vh)
  const left = clamp(b.left, 0, Math.max(vw - w, 0))
  const top = clamp(b.top, 0, Math.max(vh - h, 0))
  return { top: r1(top), right: r1(Math.max(vw - left - w, 0)), bottom: r1(Math.max(vh - top - h, 0)), left: r1(left), round: r1(Math.min(w, h, 64) / 2) }
}
export const insetPath = (i: Inset): string => `inset(${i.top}px ${i.right}px ${i.bottom}px ${i.left}px round ${i.round}px)`
export const FULL_PATH = insetPath({ top: 0, right: 0, bottom: 0, left: 0, round: 0 })

// ---------- 첫 화면 지도 그림의 블록 ----------
export const TILE = { w: 150, h: 190, x0: -260, y0: -190, cols: 4, rows: 3 } as const
export type Tile = { x: number; y: number; order: number }
/** 그림 영역(viewBox -195..195 × -150..250)을 덮는 블록 12개. order는 왼쪽 위에서 오른쪽 아래로 번지는 순서. */
export function townTiles(): Tile[] {
  const out: Tile[] = []
  for (let r = 0; r < TILE.rows; r++) for (let c = 0; c < TILE.cols; c++) out.push({ x: TILE.x0 + c * TILE.w, y: TILE.y0 + r * TILE.h, order: c + r })
  return out
}
/** 블록 사이 길(점선). 블록마다 위·왼쪽 변을 그린다(무늬로 채우던 때와 같은 모양). */
export const roadPath = (tiles: Tile[]): string => tiles.map((t) => `M${t.x} ${t.y}H${t.x + TILE.w}M${t.x} ${t.y}V${t.y + TILE.h}`).join('')

// ---------- 질문 시작: 고르지 않은 예시 버튼이 흩어지는 방향 ----------
export const SCATTER_X = 28
/** picked: 누른 버튼의 순서(입력칸에서 보냈으면 -1). 누른 버튼은 움직이지 않고(말풍선으로 날아간다), 나머지는 누른 버튼에서 먼 쪽으로 빠진다. */
export function scatterOf(i: number, picked: number): { x: number; delay: number; stay: boolean } {
  if (i === picked) return { x: 0, delay: 0, stay: true }
  if (picked < 0) return { x: i % 2 === 0 ? -SCATTER_X : SCATTER_X, delay: i * 0.03, stay: false }
  return { x: i < picked ? -SCATTER_X : SCATTER_X, delay: (Math.abs(i - picked) - 1) * 0.03, stay: false }
}

// ---------- 시간(초) ----------
/** 닫기 전체 길이. 0.25초 안. */
export const CLOSE_S = 0.2
const CALM_IN = { duration: 0.15, ease: EASE_OUT } as const
const CALM_OUT = { duration: 0.1, ease: EASE_OUT } as const
const HOLD = { duration: 0.01 } as const
// 값마다 전환을 따로 주면 바깥 delay가 먹지 않는다(motion 14). 그래서 값마다 delay를 넣는다.
const riseAt = (delay: number) => ({ y: { ...SPRING.screen, delay }, opacity: { ...FADE, delay } })
const SHOWN_CLIP = 'inset(0% 0% 0% 0%)'
const FOLDED_CLIP = 'inset(0% 0% 100% 0%)'

/** 대화 화면 면(열기·닫기). from은 검색창 자리. 닫을 때는 그때 다시 잰 자리를 넘긴다. */
type Enter = Pick<MotionProps, 'initial' | 'animate' | 'exit'>

export function rootMotion(calm: boolean, from: Inset): Enter {
  if (calm) return { initial: { opacity: 0 }, animate: { opacity: 1, transition: CALM_IN }, exit: { opacity: 0, transition: CALM_OUT } }
  const closed = insetPath(from)
  return {
    initial: { clipPath: closed, opacity: 0 },
    animate: { clipPath: FULL_PATH, opacity: 1, transition: { clipPath: SPRING.morph, opacity: { duration: 0.08 } } },
    exit: { clipPath: closed, opacity: 0, transition: { clipPath: { duration: CLOSE_S, ease: EASE_OUT }, opacity: { duration: 0.09, delay: CLOSE_S - 0.09, ease: 'linear' } } },
  }
}

/** 화면 안 조각들의 움직임. 줄이기(calm)면 0.15초 이하 페이드만 남는다. getPicked는 질문을 시작한 순간 누른 버튼의 순서. */
/** 입력칸에서 보낸 첫 질문이 올라오는 거리(px): 가운데 영역 높이에서 말풍선 자리를 뺀 만큼. 영역을 넘지 않게 해서 스크롤이 생기지 않는다. */
export const RISE_NEAR = 36
export const firstRiseY = (bodyHeight: number): number => Math.max(RISE_NEAR, Math.round(bodyHeight) - 140)

export type ChatMotion = {
  calm: boolean
  scrim: Enter
  top: Enter
  foot: Enter
  empty: Variants
  town: Variants
  block: Variants
  roads: Variants
  route: Variants
  pin: Variants
  title: Variants
  ex: Variants
  list: Enter
  /** 내 말풍선이 입력칸 쪽에서 올라온다. dy는 올라오는 거리(px) */
  rise: (dy?: number) => Enter
  reply: Enter
  /** 예시 버튼 → 내 말풍선(같은 layoutId). 줄이기에서는 없다. */
  fly: Transition | null
}

export function chatMotion(calm: boolean, getPicked: () => number = () => -1): ChatMotion {
  if (calm) {
    const fade: Enter = { initial: { opacity: 0 }, animate: { opacity: 1, transition: CALM_IN }, exit: { opacity: 0, transition: CALM_OUT } }
    return {
      calm: true,
      scrim: fade,
      top: {},
      foot: {},
      empty: { hide: { opacity: 0 }, show: { opacity: 1, transition: CALM_IN }, out: { opacity: 0, transition: CALM_OUT } },
      town: {},
      block: {},
      roads: {},
      route: {},
      pin: {},
      title: {},
      ex: {},
      list: { exit: { opacity: 0, transition: CALM_OUT } },
      rise: () => ({ initial: { opacity: 0 }, animate: { opacity: 1, transition: CALM_IN } }),
      reply: { initial: { opacity: 0 }, animate: { opacity: 1, transition: CALM_IN } },
      fly: null,
    }
  }
  return {
    calm: false,
    // 뒤 화면을 살짝 어둡게: 흰 면이 흰 홈 위에서 자라는 것이 보이게 한다
    scrim: { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: 0.24, ease: EASE_OUT } }, exit: { opacity: 0, transition: { duration: CLOSE_S, ease: EASE_OUT } } },
    top: { initial: { opacity: 0, y: -8 }, animate: { opacity: 1, y: 0, transition: riseAt(0.04) } },
    foot: { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0, transition: riseAt(0.04) } },
    // 아래는 첫 화면 묶음(variants: hide → show → out). 묶음이 이름을 내려 주고 조각마다 제 시간에 움직인다.
    empty: {
      hide: { opacity: 1 },
      show: { opacity: 1 },
      // 조각이 먼저 빠지고, 흰 바탕은 조금 늦게 걷힌다(누른 버튼이 날아가는 동안 겹쳐 보이게)
      out: { opacity: 0, transition: { duration: 0.2, delay: 0.1, ease: 'linear' } },
    },
    town: {
      hide: { clipPath: SHOWN_CLIP, y: 0, opacity: 1 },
      show: { clipPath: SHOWN_CLIP, y: 0, opacity: 1 },
      out: { clipPath: FOLDED_CLIP, y: -18, opacity: 0, transition: { duration: 0.28, ease: EASE_OUT, opacity: { duration: 0.22, delay: 0.06, ease: 'linear' } } },
    },
    block: {
      hide: { opacity: 0, y: 14 },
      show: (order: number) => ({ opacity: 1, y: 0, transition: riseAt(0.08 + order * 0.035) }),
    },
    roads: { hide: { opacity: 0 }, show: { opacity: 1, transition: { duration: 0.3, delay: 0.1, ease: EASE_OUT } } },
    // 길은 화면 밖 아래에서 올라오므로 절반쯤부터 그린다(보이는 구간이 곧바로 그려지게)
    route: {
      hide: { pathLength: 0.5, opacity: 0 },
      show: { pathLength: 1, opacity: 0.45, transition: { pathLength: { duration: 0.45, delay: 0.26, ease: EASE_OUT }, opacity: { duration: 0.12, delay: 0.26 } } },
    },
    pin: {
      hide: { opacity: 0, y: -46 },
      show: { opacity: 1, y: 0, transition: { y: { ...SPRING.pop, delay: 0.46 }, opacity: { duration: 0.1, delay: 0.46 } } },
    },
    title: {
      hide: { opacity: 0, y: 16 },
      show: { opacity: 1, y: 0, transition: riseAt(0.16) },
      out: { opacity: 0, y: -14, transition: { duration: 0.16, ease: EASE_OUT } },
    },
    ex: {
      hide: { opacity: 0, y: 18, x: 0, scale: 1 },
      show: (i: number) => ({ opacity: 1, y: 0, x: 0, scale: 1, transition: riseAt(0.22 + i * 0.06) }),
      out: (i: number) => {
        const s = scatterOf(i, getPicked())
        if (s.stay) return { opacity: 1, transition: HOLD }
        return { opacity: 0, x: s.x, scale: 0.96, transition: { duration: 0.18, delay: s.delay, ease: EASE_OUT } }
      },
    },
    list: { exit: { opacity: 0, transition: FADE_OUT } },
    // 입력칸에서 보낸 질문: 입력칸 쪽(오른쪽 아래)에서 말풍선이 올라온다
    rise: (dy = RISE_NEAR) => ({
      initial: { opacity: 0, y: dy, scale: 0.92 },
      animate: { opacity: 1, y: 0, scale: 1, transition: { y: dy > RISE_NEAR ? SPRING.fly : SPRING.screen, scale: SPRING.screen, opacity: FADE } },
    }),
    // 답을 찾는 표시(와 답): 말풍선이 앉은 뒤에 올라온다
    reply: { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0, transition: riseAt(0.2) } },
    // 예시 버튼 → 내 말풍선(같은 layoutId)
    fly: { layout: SPRING.fly },
  }
}
/** 예시 버튼과 첫 말풍선을 잇는 이름 */
export const flyId = (text: string): string => 'ac-q:' + text.trim()
