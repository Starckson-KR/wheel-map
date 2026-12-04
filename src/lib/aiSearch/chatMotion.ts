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

// ---------- 질문 시작: 고르지 않은 예시 줄이 빠지는 방향 ----------
export const SCATTER_X = 28
/** picked: 누른 줄의 순서(윗면 입력칸에서 보냈으면 -1). 누른 줄은 움직이지 않고(말풍선으로 날아간다), 나머지는 누른 줄에서 먼 쪽으로 빠진다. */
export function scatterOf(i: number, picked: number): { x: number; delay: number; stay: boolean } {
  if (i === picked) return { x: 0, delay: 0, stay: true }
  if (picked < 0) return { x: i % 2 === 0 ? -SCATTER_X : SCATTER_X, delay: i * 0.03, stay: false }
  return { x: i < picked ? -SCATTER_X : SCATTER_X, delay: (Math.abs(i - picked) - 1) * 0.03, stay: false }
}

// ---------- 질문 시작: 무엇이 내 말풍선으로 날아가나 ----------
/** 예시 줄과 첫 말풍선을 잇는 이름 */
export const flyId = (text: string): string => 'ac-q:' + text.trim()
/** 윗면 입력칸과 첫 말풍선을 잇는 이름 */
export const ASK_FLY = 'ac-q-ask'
/** 첫 말풍선이 이어 받을 이름: 예시 줄을 눌렀으면 그 줄, 윗면 입력칸에서 보냈으면(-1) 입력칸.
 * 첫 화면에서 시작하지 않았거나(null) 줄이기면 날아가지 않는다. */
export function flyKeyFor(calm: boolean, picked: number | null, examples: readonly string[]): string | undefined {
  if (calm || picked === null) return undefined
  return picked >= 0 && picked < examples.length ? flyId(examples[picked]) : ASK_FLY
}

// ---------- 질문 시작: 파란 윗면이 접히는 만큼 ----------
/** 파란 윗면(높이 heroH)을 흰 위 줄(높이 topH)만 남기고 접을 때 아래에서 잘라 내는 높이(px). 잴 수 없으면 0(접지 않고 흐려지기만 한다). */
export const foldPx = (heroH: number, topH: number): number => (heroH > 0 && topH > 0 ? Math.max(0, Math.round(heroH - topH)) : 0)
const foldClip = (px: number): string => `inset(0px 0px ${px}px 0px)`

// ---------- 시간(초)·거리(px) ----------
/** 이어지는 질문의 말풍선이 올라오는 거리(px) */
export const RISE_NEAR = 36
/** 닫기 전체 길이. 0.25초 안. */
export const CLOSE_S = 0.2
const CALM_IN = { duration: 0.15, ease: EASE_OUT } as const
const CALM_OUT = { duration: 0.1, ease: EASE_OUT } as const
// 말풍선으로 날아가는 것(누른 줄·윗면 입력칸): 같은 자리에서 말풍선이 이어 받으므로 제 모습은 곧바로 걷는다(둘이 겹쳐 보이지 않게)
const HAND_OVER = { opacity: 0, transition: { duration: 0.08, ease: 'linear' } } as const
// 값마다 전환을 따로 주면 바깥 delay가 먹지 않는다(motion 14). 그래서 값마다 delay를 넣는다.
const riseAt = (delay: number) => ({ y: { ...SPRING.screen, delay }, opacity: { ...FADE, delay } })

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

/** 화면 안 조각들의 움직임. 줄이기(calm)면 0.15초 이하 페이드만 남는다. */
export type ChatMotion = {
  calm: boolean
  scrim: Enter
  foot: Enter
  // 아래 여덟 개는 첫 화면 묶음(variants: hide → show → out). 묶음(first)이 이름을 내려 주고 조각마다 제 시간에 움직인다.
  first: Variants
  hero: Variants
  heroBg: Variants
  bar: Variants
  title: Variants
  sheet: Variants
  ask: Variants
  label: Variants
  ex: Variants
  list: Enter
  /** 이어지는 질문의 내 말풍선이 바닥 입력칸 쪽에서 올라온다 */
  rise: Enter
  reply: Enter
  /** 예시 줄·윗면 입력칸 → 내 말풍선(같은 layoutId). 줄이기에서는 없다. */
  fly: Transition | null
}

/** getPicked: 질문을 시작한 순간 누른 줄의 순서(윗면 입력칸이면 -1). getFold: 그 순간 파란 윗면을 접을 높이(foldPx). */
export function chatMotion(calm: boolean, getPicked: () => number = () => -1, getFold: () => number = () => 0): ChatMotion {
  if (calm) {
    const fade: Enter = { initial: { opacity: 0 }, animate: { opacity: 1, transition: CALM_IN }, exit: { opacity: 0, transition: CALM_OUT } }
    return {
      calm: true,
      scrim: fade,
      foot: {},
      first: { hide: { opacity: 0 }, show: { opacity: 1, transition: CALM_IN }, out: { opacity: 0, transition: CALM_OUT } },
      hero: {},
      heroBg: {},
      bar: {},
      title: {},
      sheet: {},
      ask: {},
      label: {},
      ex: {},
      list: { animate: { opacity: 1, transition: CALM_IN }, exit: { opacity: 0, transition: CALM_OUT } },
      rise: { initial: { opacity: 0 }, animate: { opacity: 1, transition: CALM_IN } },
      reply: { initial: { opacity: 0 }, animate: { opacity: 1, transition: CALM_IN } },
      fly: null,
    }
  }
  return {
    calm: false,
    // 뒤 화면을 살짝 어둡게: 면이 홈 위에서 자라는 것이 보이게 한다
    scrim: { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: 0.24, ease: EASE_OUT } }, exit: { opacity: 0, transition: { duration: CLOSE_S, ease: EASE_OUT } } },
    // 바닥 입력칸: 첫 질문을 보낸 뒤 아래에서 올라온다
    foot: { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0, transition: riseAt(0.12) } },
    first: {
      hide: { opacity: 0 },
      show: { opacity: 1, transition: { duration: 0.1, ease: 'linear' } },
      // 조각이 먼저 빠지고, 바탕은 조금 늦게 걷힌다(누른 줄이 날아가는 동안 겹쳐 보이게)
      out: { opacity: 0, transition: { duration: 0.2, delay: 0.12, ease: 'linear' } },
    },
    // 파란 윗면: 열릴 때는 바탕이 위에서 아래로 펼쳐지고, 질문을 시작하면 흰 위 줄 높이까지 위로 접힌다
    hero: {
      hide: { clipPath: foldClip(0) },
      show: { clipPath: foldClip(0) },
      out: () => ({ clipPath: foldClip(getFold()), transition: { duration: 0.3, ease: EASE_OUT } }),
    },
    heroBg: { hide: { scaleY: 0.45 }, show: { scaleY: 1, transition: { ...SPRING.morph, delay: 0.02 } } },
    // 질문을 시작하면 글자를 먼저 걷어, 밑에서 드러나는 흰 위 줄의 제목과 겹치지 않게 한다
    bar: { hide: { opacity: 0, y: -8 }, show: { opacity: 1, y: 0, transition: riseAt(0.06) }, out: { opacity: 0, transition: { duration: 0.1, ease: EASE_OUT } } },
    title: {
      hide: { opacity: 0, y: 18 },
      show: { opacity: 1, y: 0, transition: riseAt(0.12) },
      out: { opacity: 0, y: -14, transition: { duration: 0.16, ease: EASE_OUT } },
    },
    // 흰 아랫면이 파란 윗면 위로 올라와 앉는다
    sheet: { hide: { y: 28 }, show: { y: 0, transition: { ...SPRING.screen, delay: 0.04 } } },
    ask: {
      hide: { opacity: 0, y: 14, scale: 0.96 },
      show: { opacity: 1, y: 0, scale: 1, transition: { ...riseAt(0.18), scale: { ...SPRING.screen, delay: 0.18 } } },
      // 입력칸에서 보냈으면 입력칸이 말풍선으로 날아가고, 예시 줄을 눌렀으면 위로 빠진다
      out: () => (getPicked() < 0 ? HAND_OVER : { opacity: 0, y: -10, transition: { duration: 0.16, ease: EASE_OUT } }),
    },
    label: {
      hide: { opacity: 0, y: 12 },
      show: { opacity: 1, y: 0, transition: riseAt(0.24) },
      out: { opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } },
    },
    ex: {
      hide: { opacity: 0, y: 18, x: 0 },
      show: (i: number) => ({ opacity: 1, y: 0, x: 0, transition: riseAt(0.28 + i * 0.06) }),
      out: (i: number) => {
        const s = scatterOf(i, getPicked())
        if (s.stay) return HAND_OVER
        return { opacity: 0, x: s.x, transition: { duration: 0.18, delay: s.delay, ease: EASE_OUT } }
      },
    },
    // 사라지는 도중에 다시 나타나면(「새 대화」 직후 곧바로 물음) 투명한 채 굳지 않게 「다시 보이기」 값을 같이 둔다(12/3 점검 가-8)
    list: { animate: { opacity: 1, transition: FADE }, exit: { opacity: 0, transition: FADE_OUT } },
    rise: {
      initial: { opacity: 0, y: RISE_NEAR, scale: 0.92 },
      animate: { opacity: 1, y: 0, scale: 1, transition: { y: SPRING.screen, scale: SPRING.screen, opacity: FADE } },
    },
    // 답을 찾는 표시(와 답): 말풍선이 앉은 뒤에 올라온다
    reply: { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0, transition: riseAt(0.2) } },
    fly: { layout: SPRING.fly },
  }
}
