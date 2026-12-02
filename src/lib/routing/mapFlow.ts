// 동행지도 탭의 화면 흐름(화면 코드가 없는 순수 함수): 위 막대 하나 + 아래 시트 하나가 상태에 따라 내용만 바뀐다.
//  home 처음 · search 검색 목록 · place 장소를 고름 · start 출발을 모름 · route 길 결과
//  질문의 답(대화 시트)은 home 위에 얹히므로 여기 상태가 아니다. 길찾기가 끝나 home으로 돌아오면 대화가 다시 보인다.
// ×는 늘 바로 앞 상태로 돌아간다. 검색 목록은 고르는 동안만 떠 있는 화면이라 고르고 나면 앞 상태로 남지 않는다.
import type { DemoPair, Place } from './provider.ts'

export type Screen = 'home' | 'search' | 'place' | 'start' | 'route'
/** 검색 목록에서 고르는 것: 그냥 장소, 출발, 도착 */
export type Want = 'place' | 'from' | 'to'
export type View = {
  screen: Screen
  want: Want
  q: string
  /** 검색어와 이름이 똑같은 곳이 하나면 목록에서 바로 고른다(질문의 답·홈에서 장소 이름을 들고 온 때) */
  auto: boolean
  place: Place | null
  from: Place | null
  to: Place | null
}
export type Flow = { view: View; back: View[]; /** 출발을 고를 때 쓸 장소 말(홈에서 출발까지 들고 온 때) */ fromQ: string }

const HOME: View = { screen: 'home', want: 'place', q: '', auto: false, place: null, from: null, to: null }
export const homeFlow = (): Flow => ({ view: HOME, back: [], fromQ: '' })

const push = (f: Flow, view: View): Flow => ({ ...f, view, back: [...f.back, f.view] })
const replace = (f: Flow, view: View): Flow => ({ ...f, view })

const pop = (f: Flow): Flow => (f.back.length === 0 ? homeFlow() : { ...f, view: f.back[f.back.length - 1], back: f.back.slice(0, -1) })
/** ×: 바로 앞 상태로. 더 앞이 없으면 처음. 처음으로 돌아오면 들고 온 출발 말도 버린다 */
export function goBack(f: Flow): Flow {
  const out = pop(f)
  return out.view.screen === 'home' ? { ...out, fromQ: '' } : out
}
/** 목록에서 고르고 넘어갈 때: 목록만 걷어 낸다(들고 온 출발 말은 남는다) */
const dropSearch = (f: Flow): Flow => (f.view.screen === 'search' ? pop(f) : f)

export function openSearch(f: Flow, want: Want, opt: { q?: string; auto?: boolean; from?: Place | null; to?: Place | null } = {}): Flow {
  const base = dropSearch(f)
  const v = base.view
  return push(base, {
    ...HOME,
    screen: 'search',
    want,
    q: opt.q ?? '',
    auto: !!opt.auto && !!opt.q?.trim(),
    from: opt.from !== undefined ? opt.from : v.from,
    to: opt.to !== undefined ? opt.to : v.to,
  })
}

/** 글자를 고치면 자동으로 고르지 않는다 */
export const setQuery = (f: Flow, q: string): Flow => (f.view.screen === 'search' ? replace(f, { ...f.view, q, auto: false }) : f)
/** 자동으로 고를 것이 없었다: 목록에서 직접 고르게 둔다 */
export const stopAuto = (f: Flow): Flow => (f.view.screen === 'search' && f.view.auto ? replace(f, { ...f.view, auto: false }) : f)

/** 같은 곳(5m 안): 이 둘 사이의 길은 찾지 않는다 */
export const samePlace = (a: Place, b: Place): boolean => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 91000) < 5

/** 출발·도착이 정해진 만큼 다음 화면으로: 도착 모름(출발과 같은 곳이어도) → 도착 목록, 출발 모름 → start, 둘 다 → route */
function settle(f: Flow, from: Place | null, to: Place | null): Flow {
  const base = dropSearch(f)
  if (!to || (from && samePlace(from, to))) return openSearch(base, 'to', { from, to: null })
  const next: View = { ...HOME, screen: from ? 'route' : 'start', from, to }
  const cur = base.view.screen
  const out = cur === next.screen || cur === 'route' ? replace(base, next) : push(base, next)
  return { ...(!from && out.fromQ ? openSearch(out, 'from', { q: out.fromQ, auto: true }) : out), fromQ: '' }
}

/** 목록에서 장소를 골랐다 */
export function pickPlace(f: Flow, p: Place): Flow {
  const v = f.view
  if (v.want === 'from') return settle(f, p, v.to)
  if (v.want === 'to') return settle(f, v.from, p)
  const base = dropSearch(f)
  const next: View = { ...HOME, screen: 'place', place: p }
  return base.view.screen === 'place' ? replace(base, next) : push(base, next)
}

/** 장소 시트의 「출발」「도착」 */
export function chooseRole(f: Flow, role: 'from' | 'to'): Flow {
  const p = f.view.place
  if (f.view.screen !== 'place' || !p) return f
  return role === 'to' ? settle(f, null, p) : openSearch(f, 'to', { from: p, to: null })
}

/** 출발을 정했다. auto(위치를 스스로 채움)면 start는 거치지 않은 것으로 본다(도착에 이미 와 있으면 채우지 않는다) */
export function setFrom(f: Flow, from: Place, auto = false): Flow {
  const v = f.view
  if (auto && v.to && samePlace(from, v.to)) return f
  if (v.screen === 'start' && auto) return replace(f, { ...v, screen: 'route', from })
  if (v.screen === 'start' || v.screen === 'route') return settle(f, from, v.to)
  return f
}

export const pairPlaces = (p: DemoPair): { from: Place; to: Place } => ({
  from: { id: p.from.stopId, name: p.fromName, lat: p.from.lat, lng: p.from.lng },
  to: { id: p.to.stopId, name: p.toName, lat: p.to.lat, lng: p.to.lng },
})
/** 추천 경로: 출발·도착이 다 정해져 바로 결과로 */
export function pickPair(f: Flow, p: DemoPair): Flow {
  const { from, to } = pairPlaces(p)
  return settle(f, from, to)
}

/** 출발·도착 바꾸기: 되돌아갈 화면(장소·출발 고르기)도 바뀐 도착을 보인다 */
export function swapEnds(f: Flow): Flow {
  const v = f.view
  if (v.screen !== 'route') return f
  const to = v.from
  const back = f.back.map((b) => (b.screen === 'start' ? { ...b, to } : b.screen === 'place' ? { ...b, place: to } : b.screen === 'route' ? { ...b, from: v.to, to } : b))
  return { ...f, back, view: { ...v, from: v.to, to } }
}

/** 길찾기를 들고 여는 첫 상태(홈의 길찾기·질문의 답): 도착을 모르면 도착 목록부터 */
export function routeFlow(f: Flow, to: string | null, from: string | null = null): Flow {
  return openSearch({ ...f, fromQ: from ?? '' }, 'to', { q: to ?? '', auto: true, from: null, to: null })
}

/** 화면 뒤에 남아 있는 길 결과(검색 목록이 위에 떠 있어도 결과는 그대로 둔다) */
export function routeView(f: Flow): View | null {
  if (f.view.screen === 'route') return f.view
  const under = f.back[f.back.length - 1]
  return f.view.screen === 'search' && under?.screen === 'route' ? under : null
}

/** 지금 출발·도착이 시연 경로(저장된 길)면 그 경로의 id */
export function pairIdOf(from: Place | null, to: Place | null, pairs: DemoPair[]): string | null {
  if (!from || !to) return null
  const same = (a: Place, b: { lat: number; lng: number }) => a.lat === b.lat && a.lng === b.lng
  return pairs.find((p) => same(from, p.from) && same(to, p.to))?.id ?? null
}

/** 자동으로 찾을 길의 이름표(출발·도착 좌표). 둘 중 하나라도 없으면 null */
export function routeKey(from: Place | null, to: Place | null): string | null {
  return from && to ? `${from.lat},${from.lng}|${to.lat},${to.lng}` : null
}

/** 자동 찾기: 출발·도착이 바뀔 때 한 번만 찾고, 같은 길을 또 부르지 않는다. 길이 없어지면(null) 다음에 다시 찾는다.
 *  again: 같은 길을 사용자가 다시 골랐고 앞 결과가 실패했거나 낡았다 → 한 번 더 찾는다 */
export function makeAutoRun() {
  let last: string | null = null
  return (key: string | null, again = false): boolean => {
    if (key === last && !again) return false
    last = key
    return key !== null
  }
}

/** 한 번만 쓰는 요청(저상버스로 들어온 첫 길): take가 한 번 true를 돌려주면 꺼진다. drop은 쓰지 않고 끈다 */
export function makeOnce(on: boolean) {
  return {
    take: (): boolean => {
      const v = on
      on = false
      return v
    },
    drop: (): void => {
      on = false
    },
  }
}

/** 이름 앞의 시 이름(「전남광주통합특별시 북구청」)을 뗀다. 뒤에 빈칸이 있거나 구 이름이 이어질 때만(「광주광역시의회」는 그대로) */
export const shortPlace = (name: string): string => name.replace(/^(전남광주통합특별시|광주광역시)(\s+(?=\S)|(?=(동|서|남|북|광산)구))/, '')
const bare = (s: string) => shortPlace(s).replace(/\s+/g, '')
/** 검색 목록 순서: 이름이 검색어와 같은 곳 → 이름이 검색어로 시작하는 곳 → 나머지(묶음 안은 지금 순서) */
export function nameFirst<T extends { place_name: string }>(q: string, items: T[]): T[] {
  const w = bare(q)
  if (!w) return items
  const w2 = bare(q.trim().replace(/^광주시?\s+/, '')) // 「광주 북구청」이라고 써도 「북구청」이 같은 이름
  const rank = (x: T) => (bare(x.place_name) === w || bare(x.place_name) === w2 ? 0 : bare(x.place_name).startsWith(w) ? 1 : 2)
  // 시작하는 묶음 안에서는 이름이 짧은 곳(검색어에 가까운 곳)이 앞. 같은 길이는 지금 순서(정렬은 안정)
  const len = (x: T) => (rank(x) === 1 ? bare(x.place_name).length : 0)
  return items.map((x) => ({ x, r: rank(x), l: len(x) })).sort((a, b) => a.r - b.r || a.l - b.l).map((e) => e.x)
}
/** 이름이 검색어와 똑같은 곳이 하나뿐일 때만 그곳(비슷한 이름은 사용자가 고른다) */
export function exactMatch<T extends { place_name: string }>(q: string, items: T[]): T | null {
  const w = bare(q)
  const hit = items.filter((x) => bare(x.place_name) === w)
  return w && hit.length === 1 ? hit[0] : null
}
