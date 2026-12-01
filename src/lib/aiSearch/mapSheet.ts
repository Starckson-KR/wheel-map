import { create } from 'zustand'
import type { Turn } from './chatTypes'

// 지도 탭 위 대화 시트(시안 C)의 상태. 대화 자체는 chatStore(useChat)에 있고, 여기에는 시트 모양에 관한 것만 둔다.

export type Engine = 'unknown' | 'on' | 'off'
export type SheetMode = 'full' | 'peek' // full = 펼친 시트, peek = 아래에 한 줄만

// 엔진이 켜져 있는지는 빈 질문({})을 한 번 보내 본 응답으로 안다: 켜져 있으면 모델을 부르기 전에 400(bad_request)으로 돌려주고(비용 없음),
// 꺼져 있으면 404다. answerClient가 「꺼짐」으로 보는 상태와 같다.
export function engineFromStatus(status: number | null): Engine {
  if (status === null) return 'unknown'
  if (status === 404 || status === 405 || status === 503 || status === 403) return 'off'
  if (status === 400 || status === 413 || status === 429) return 'on'
  return 'unknown'
}

export async function probeEngine(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 5000): Promise<Engine> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url.replace(/\/+$/, '') + '/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: ctl.signal,
    })
    return engineFromStatus(res.status)
  } catch {
    return 'unknown'
  } finally {
    clearTimeout(t)
  }
}

// 시트에 보일 턴: 직전 1~2개만(긴 기록은 지도 위에 올리지 않는다)
export const SHEET_TURNS = 2
export const sheetTurns = (turns: Turn[]): Turn[] => turns.slice(-SHEET_TURNS)

// 시트가 화면에 있는지. 대화가 열려 있거나 빈 시트를 열어 둔 상태에서, 지도 탭이 보이고 다른 지도 화면(길찾기·상세·검색)이 앞에 없을 때.
export function sheetShown(p: { chatOpen: boolean; asking: boolean; active: boolean; suspended: boolean }): boolean {
  return p.active && !p.suspended && (p.chatOpen || p.asking)
}

// 홈이 대화 화면으로 덮이는 조건: 홈에서 연 대화만. 지도에서 이어 간 대화(홈에서 「길찾기 열기」로 온 것도)는 지도 시트에만 남는다
export const homeChatShown = (p: { chatOpen: boolean; onMap: boolean }): boolean => p.chatOpen && !p.onMap

type MapSheetState = {
  engine: Engine
  asking: boolean
  mode: SheetMode
  /** 지금 대화가 지도 시트의 것인가(지도 탭에서 한 번이라도 보였다) */
  onMap: boolean
}

export const useMapSheet = create<MapSheetState>(() => ({ engine: 'unknown', asking: false, mode: 'full', onMap: false }))

let probing: Promise<void> | null = null
let probedAt = 0
const REPROBE_MS = 10 * 60 * 1000

/** 지도 탭이 보일 때 한 번(그 뒤 10분마다) 엔진이 켜져 있는지 알아 둔다. 알 수 없으면 「물어보기」 자리를 보이지 않는다. */
export function ensureEngineProbe(url: string, fetchImpl?: typeof fetch): Promise<void> {
  const known = useMapSheet.getState().engine !== 'unknown'
  if (probing) return probing
  if (known && Date.now() - probedAt < REPROBE_MS) return Promise.resolve()
  probing = probeEngine(url, fetchImpl).then((engine) => {
    useMapSheet.setState({ engine })
    probedAt = Date.now()
    probing = null
  })
  return probing
}

export const sheetActions = {
  /** 빈 시트(예시 질문)를 펼쳐 연다 */
  openAsk: () => useMapSheet.setState({ asking: true, mode: 'full' }),
  expand: () => useMapSheet.setState({ mode: 'full' }),
  peek: () => useMapSheet.setState({ mode: 'peek' }),
  /** 대화가 지도로 넘어왔다: 홈으로 나가도 홈을 덮지 않는다 */
  own: () => useMapSheet.setState({ onMap: true }),
  /** 대화를 끝내며 시트도 닫는다(대화 기록은 부른 쪽이 closeChat으로 지운다) */
  reset: () => useMapSheet.setState({ asking: false, mode: 'full', onMap: false }),
}
