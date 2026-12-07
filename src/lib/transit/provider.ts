import stored from '../../../data/routes/transit.json'
import { ACCOUNT_URL } from '../config.ts'
import { fetchWithTimeout, RELAY_TIMEOUT_MS } from '../fetchTimeout.ts'
import type { Place } from '../routing/provider.ts'
import type { TItinerary } from './parse.ts'

// 대중교통(버스) 경로 가져오기(7단계). 순서: 저장된 시연 경로(data/routes/transit.json) → 새 구간은 ODsay 대중교통 길찾기.
//  - 개발 서버: vite 중계(/__odsay/transit, 키는 .env의 KOREACONNECT_KEY).
//  - 배포(GitHub Pages): Cloudflare Worker의 /transit(worker/src/transit.ts, 키는 Worker secret, 캐시·하루 상한·IP 제한).
// 키는 브라우저에 없다. 저상버스 여부는 이 경로에 없고, 화면이 광주 BIS(LOW_BUS)로 따로 채운다.

type Stored = Record<string, { fetchedAt: string; itineraries: TItinerary[]; noRoute?: string }>
const STORED = (stored as unknown as { pairs: Stored }).pairs
type Provider = 'odsay'

// 저장본이 없는 구간도 찾을 수 있다(배포판은 Worker, 개발 서버는 중계가 맡는다).
export const TRANSIT_FREE_SEARCH = true

export type TransitFetch =
  | { ok: true; itineraries: TItinerary[]; source: 'stored' | 'relay'; provider: Provider; cached?: boolean; fetchedAt?: string }
  | { ok: false; message: string; kind: TransitFailKind }

/** 못 찾은 까닭: 잠깐의 실패(fail, 다시 해 볼 수 있음) · 오늘 한도(limit) · 이 두 곳을 잇는 버스 없음(noroute) · 그 밖(other) */
export type TransitFailKind = 'fail' | 'limit' | 'noroute' | 'other'

export const hasStoredTransit = (pairId: string | null) => !!pairId && !!STORED[pairId]

/** 시연 쌍의 저장본이 '길 없음'(가까운 거리 등)이다. 버스 카드를 흐리게 두는 데 쓴다 */
export const hasStoredNoRoute = (pairId: string | null) => !!pairId && !!STORED[pairId]?.noRoute

/** 저장된 버스 경로의 가장 빠른 소요(초). 없으면 null(카드에 시간을 보이는 데만 쓴다) */
export function storedTransitSummary(pairId: string | null): { time: number; count: number } | null {
  const s = pairId ? STORED[pairId] : undefined
  if (!s || s.itineraries.length === 0) return null
  return { time: Math.min(...s.itineraries.map((i) => i.time)), count: s.itineraries.length }
}

type Relay = { ok: true; itineraries: TItinerary[]; cached: boolean } | { ok: false; status: number; message: string }

const NO_ROUTE = 422 // 「이 두 곳을 잇는 버스가 없다」는 답(중계·Worker 공통)
/** 이 화면에서 기억해 두고 다시 조회하지 않을 답: 찾은 길과 「길이 없다」 */
export const keepAnswer = (r: { ok: boolean; status?: number }): boolean => r.ok || r.status === NO_ROUTE
const FAIL = '지금은 버스 경로를 찾지 못했어요.'
const messageOf = (status: number, body: { error?: string }): string =>
  status === 429 ? body.error || '오늘 버스 경로 조회 한도에 닿았어요.' : status === 404 || status === 405 ? FAIL : body.error || FAIL

async function viaDevRelay(url: string, from: Place, to: Place): Promise<Relay> {
  try {
    const r = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: [from.lat, from.lng], to: [to.lat, to.lng] }),
      },
      RELAY_TIMEOUT_MS,
    )
    const body = (await r.json().catch(() => ({}))) as { itineraries?: TItinerary[]; cached?: boolean; error?: string }
    if (!r.ok || !body.itineraries) return { ok: false, status: r.status, message: messageOf(r.status, body) }
    return { ok: true, itineraries: body.itineraries, cached: !!body.cached }
  } catch {
    return { ok: false, status: 0, message: FAIL }
  }
}

async function viaWorker(from: Place, to: Place): Promise<Relay> {
  const q = `from=${from.lat.toFixed(6)},${from.lng.toFixed(6)}&to=${to.lat.toFixed(6)},${to.lng.toFixed(6)}`
  try {
    const r = await fetchWithTimeout(`${ACCOUNT_URL}/transit?${q}`, {}, RELAY_TIMEOUT_MS)
    const body = (await r.json().catch(() => ({}))) as { itineraries?: TItinerary[]; cached?: boolean; error?: string }
    if (!r.ok || !body.itineraries) return { ok: false, status: r.status, message: messageOf(r.status, body) }
    return { ok: true, itineraries: body.itineraries, cached: !!body.cached }
  } catch {
    return { ok: false, status: 0, message: FAIL }
  }
}

// 이번에 이미 조회했거나 조회 중인 길, 길이 없다고 답한 길(걷기·버스를 오가도 하루 한도를 또 쓰지 않는다)
const seen = new Map<string, Promise<Relay>>()

export async function fetchTransit(pairId: string | null, from: Place, to: Place, allowRelay: boolean): Promise<TransitFetch> {
  const s = pairId ? STORED[pairId] : undefined
  if (s?.noRoute) return { ok: false, message: s.noRoute, kind: 'noroute' } // 저장된 '길 없음'(가까운 거리 등): 개발 서버 중계의 422와 같은 결과
  if (s) return { ok: true, itineraries: s.itineraries, source: 'stored', provider: 'odsay', fetchedAt: s.fetchedAt }
  if (!allowRelay) return { ok: false, message: '시연 경로를 고르면 버스 경로를 볼 수 있어요.', kind: 'other' }
  const key = `${from.lat},${from.lng}|${to.lat},${to.lng}`
  const ask = seen.get(key) ?? (import.meta.env.DEV ? viaDevRelay('/wheel-map/__odsay/transit', from, to) : viaWorker(from, to))
  seen.set(key, ask)
  const r = await ask
  if (!r.ok) {
    if (!keepAnswer(r)) seen.delete(key) // 길이 없다는 답은 기억하고, 잠깐의 실패·한도는 기억하지 않는다(다시 누르면 다시 찾는다)
    return { ok: false, message: r.message, kind: r.status === 429 ? 'limit' : r.status === NO_ROUTE ? 'noroute' : 'fail' }
  }
  if (r.itineraries.length === 0) return { ok: false, message: FAIL, kind: 'fail' }
  return { ok: true, itineraries: r.itineraries, source: 'relay', provider: 'odsay', cached: r.cached }
}
