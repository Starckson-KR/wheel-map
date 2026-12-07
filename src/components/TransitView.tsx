import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ROUTE_CFG } from '../lib/config'
import { lineLabel } from '../lib/bus/types.ts'
import { boardingNear, worstOf, type BoardingWarn } from '../lib/bus/boarding.ts'
import { loadBisStops, PILOT_STOPS } from '../lib/bus/data.ts'
import { matchBisStop, stopsNear, type BisStop } from '../lib/bus/stops.ts'
import { analyze, searchRoute, verdictOf, type Hit, type Obstacle, type Pt, type RouteData, type Verdict } from '../lib/routing/engine.ts'
import { summarizeNear } from '../lib/routing/guideNotes.ts'
import type { RouteOverlay } from '../lib/routing/overlay.ts'
import { makeFetcher, newStats, type Place } from '../lib/routing/provider.ts'
import type { TItinerary, TLeg } from '../lib/transit/parse.ts'
import { fetchTransit, hasStoredTransit, type TransitFailKind } from '../lib/transit/provider.ts'
import BusArrivals from './BusArrivals'
import { busColor } from '../lib/routing/busColor.ts'
import { Sentences } from './Sentences'
import { Badge, RouteCard, Tl, TlHit, TlStep, VerdictBadge } from './RouteUi'
import { fmtDist, fmtMin, WALK_COLOR } from './routeFmt'

type StopInfo = { name: string; lat: number; lng: number; bis: (BisStop & { distM: number }) | null; warns: BoardingWarn[] }
type ALeg = {
  leg: TLeg
  kind: 'walk' | 'bus'
  coords: Pt[]
  distance: number
  time: number
  hits: Hit[]
  verdict: Verdict
  detoured: boolean
  unresolved: string[]
  board?: StopInfo
  alight?: StopInfo
}
type AItin = { raw: TItinerary; legs: ALeg[]; verdict: Verdict; reasons: string[]; hasXStop: boolean }

const RANK: Record<Verdict, number> = { pass: 0, caution: 1, blocked: 2 }

/** 버스 칸에 보일 것: 찾는 중 · 걸리는 시간(초) · 못 찾은 까닭 */
export type TransitInfo = { status: 'loading' | 'done' | 'error'; time?: number; message?: string; kind?: TransitFailKind }

// 새빛콜(특별교통수단) 예약전화: data/flows/mobility.json의 예약전화와 같은 값
const SAEBITCALL_TEL = '1668-2222'

/** 버스 경로를 못 받았을 때: 까닭 한 줄 + 다시 해 보기(잠깐의 실패일 때만) + 다른 방법 한 줄 */
export function BusFail({ message, kind, onRetry, onWalk, role = 'alert' }: { message?: string; kind?: TransitFailKind; onRetry: () => void; onWalk?: () => void; role?: 'alert' }) {
  return (
    <div className="rt-fail">
      <Sentences as="p" className="rf-warn" role={role}>
        {message}
      </Sentences>
      {kind === 'fail' && (
        <button type="button" className="mf-line rt-fail-retry" onClick={onRetry}>
          다시 해 보기
        </button>
      )}
      <p className="rt-fail-alt">
        다른 방법으로{' '}
        {onWalk && (
          <button type="button" className="rt-fail-link" onClick={onWalk}>
            걷기 길 보기
          </button>
        )}
        {onWalk && ' · '}
        새빛콜 <a href={`tel:${SAEBITCALL_TEL.replace(/-/g, '')}`}>{SAEBITCALL_TEL}</a>
      </p>
    </div>
  )
}

type Props = {
  from: Place
  to: Place
  pairId: string | null
  obstacles: Obstacle[]
  onOverlay: (o: RouteOverlay | null) => void
  fitSeed?: number // 시트를 접거나 열 때 지도를 다시 맞추려는 값
  onOpenHit: (h: Hit) => void
  onInfo: (i: TransitInfo) => void
  onWalk?: () => void // 못 찾았을 때 걷기 길로 바꾸기
}

const stopInfo = (s: { name: string; lat: number; lng: number }, next: string | undefined, bis: BisStop[], obstacles: Obstacle[]): StopInfo => {
  const m = matchBisStop(s, next, bis)
  const warns = boardingNear(obstacles, [s.lat, s.lng])
  if (m) for (const w of boardingNear(obstacles, [m.stop.lat, m.stop.lng])) if (!warns.some((x) => x.id === w.id)) warns.push(w)
  return { name: s.name, lat: s.lat, lng: s.lng, bis: m ? { ...m.stop, distM: m.distM } : null, warns }
}

// 걸어가는 구간: 기존 엔진(장애요소 검사·우회)을 그대로 쓴다. 저장본이 없는 우회 조합은 배포판에서 확인하지 못한다.
async function analyzeWalk(leg: TLeg, obstacles: Obstacle[], isFirst: boolean, isLast: boolean, from: Place, to: Place): Promise<Omit<ALeg, 'leg' | 'kind'>> {
  const r = ROUTE_CFG.radiusM
  const base: RouteData = { distance: leg.distance, time: leg.time, coords: leg.coords }
  if (leg.distance < 10 || leg.coords.length < 2) return { coords: leg.coords, distance: leg.distance, time: leg.time, hits: [], verdict: 'pass', detoured: false, unresolved: [] }
  const walkHits = (h: Hit[]) => h.filter((x) => x.role === 'X' || x.role === 'T' || x.role === 'Z')
  const first = analyze(leg.coords, obstacles, r)
  if (!first.some((h) => h.role === 'X')) {
    return { coords: leg.coords, distance: leg.distance, time: leg.time, hits: walkHits(first), verdict: verdictOf(walkHits(first)), detoured: false, unresolved: [] }
  }
  // 지나가기 어려운 곳(X)이 있으면 우회를 시도한다(요청 수를 아끼려고 한 구간당 최대 3번).
  const stats = newStats()
  const a: Place = isFirst ? from : { name: leg.from.name, lat: leg.from.lat, lng: leg.from.lng }
  const b: Place = isLast ? to : { name: leg.to.name, lat: leg.to.lat, lng: leg.to.lng }
  const fetcher = makeFetcher(null, a, b, stats)
  const res = await searchRoute({
    obstacles,
    cfg: { ...ROUTE_CFG, maxAttempts: 4 },
    fetchRoute: async (via, opt) => (via.length === 0 && !opt ? base : fetcher(via, opt)),
  })
  const route = res.detour ?? res.base ?? base
  const hits = walkHits(res.detour ? res.detourHits : res.baseHits)
  const ignore = res.endpoint.map((h) => h.o.id)
  return {
    coords: route.coords,
    distance: route.distance,
    time: route.time,
    hits,
    verdict: verdictOf(hits, ignore),
    detoured: !!res.detour,
    unresolved: res.unresolved.map((h) => h.o.id),
  }
}

async function analyzeItin(it: TItinerary, obstacles: Obstacle[], bis: BisStop[], from: Place, to: Place): Promise<AItin> {
  const legs: ALeg[] = []
  const last = it.legs.length - 1
  for (let i = 0; i < it.legs.length; i++) {
    const leg = it.legs[i]
    if (leg.mode === 'WALK') {
      if (leg.distance < 1) continue // 환승 때 같은 정류장에서 0m 걷기
      legs.push({ leg, kind: 'walk', ...(await analyzeWalk(leg, obstacles, i === 0, i === last, from, to)) })
    } else {
      const st = leg.stations ?? []
      const board = st.length > 0 ? stopInfo(st[0], st[1]?.name, bis, obstacles) : stopInfo({ ...leg.from }, undefined, bis, obstacles)
      const alight = st.length > 0 ? stopInfo(st[st.length - 1], undefined, bis, obstacles) : stopInfo({ ...leg.to }, undefined, bis, obstacles)
      legs.push({ leg, kind: 'bus', coords: leg.coords, distance: leg.distance, time: leg.time, hits: [], verdict: 'pass', detoured: false, unresolved: [], board, alight })
    }
  }
  const reasons: string[] = []
  let v: Verdict = 'pass'
  let hasXStop = false
  const bump = (n: Verdict) => {
    if (RANK[n] > RANK[v]) v = n
  }
  for (const l of legs) {
    if (l.kind === 'walk') {
      bump(l.verdict)
      if (l.unresolved.length > 0) reasons.push('걷는 길에 돌아갈 수 없는 어려운 곳이 있어요')
      else if (l.verdict !== 'pass') reasons.push('걷는 길에 주의할 곳이 있어요')
    } else {
      for (const [lab, s] of [['타는', l.board], ['내리는', l.alight]] as const) {
        const w = worstOf(s?.warns ?? [])
        if (w === 'X') {
          bump('blocked')
          hasXStop = true
          reasons.push(lab === '타는' ? `타는 정류장(${s?.name})은 휠체어 탑승이 어려워요` : `내리는 정류장(${s?.name})은 휠체어로 내리기 어려워요`)
        } else if (w === 'T') {
          bump('caution')
          reasons.push(`${lab} 정류장(${s?.name})은 주의가 필요해요`)
        }
      }
    }
  }
  return { raw: it, legs, verdict: v, reasons: [...new Set(reasons)], hasXStop }
}

const ratingLabel = (r: Obstacle['rating'] | undefined) => (r === 'O' ? '○ 괜찮음' : r === 'TRIANGLE' ? '△ 주의' : r === 'X' ? 'X 어려움' : '평가 없음')

export default function TransitView({ from, to, pairId, obstacles, onOverlay, onOpenHit, onInfo, onWalk, fitSeed = 0 }: Props) {
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [kind, setKind] = useState<TransitFailKind>('fail')
  const [items, setItems] = useState<AItin[]>([])
  const [sel, setSel] = useState<number | null>(null) // 고른 경로(없으면 목록)
  const [fitN, setFitN] = useState(0) // 고르거나 목록으로 돌아올 때마다 지도를 다시 맞춘다
  const topRef = useRef<HTMLDivElement>(null)
  const [bis, setBis] = useState<BisStop[]>([])
  const run = useRef(0)
  const fitKey = useRef(0)
  const obsRef = useRef(obstacles)
  obsRef.current = obstacles

  const load = async (allowRelay: boolean) => {
    const my = ++run.current
    setStatus('loading')
    setMessage('')
    const r = await fetchTransit(pairId, from, to, allowRelay)
    if (my !== run.current) return
    if (!r.ok) {
      setStatus('error')
      setMessage(r.message)
      setKind(r.kind)
      return
    }
    try {
      const list = await loadBisStops()
      const analyzed = await Promise.all(r.itineraries.map((it) => analyzeItin(it, obsRef.current, list, from, to)))
      if (my !== run.current) return
      analyzed.sort((a, b) => RANK[a.verdict] - RANK[b.verdict] || a.raw.time - b.raw.time)
      setBis(list)
      setItems(analyzed)
      setSel(analyzed.length === 1 ? 0 : null)
      setFitN((n) => n + 1)
      fitKey.current = my
      setStatus('done')
    } catch {
      if (my === run.current) {
        setStatus('error')
        setMessage('버스 경로를 살펴보는 중에 문제가 생겼어요.')
        setKind('fail')
      }
    }
  }

  // 이 화면은 버스 칸을 눌렀을 때만 열린다: 저장된 경로는 그대로, 아니면 지금 한 번 조회한다(하루 조회 한도가 있어 미리 부르지 않는다)
  useEffect(() => {
    setItems([])
    void load(!hasStoredTransit(pairId))
    return () => void run.current++
    // 출발·도착이 바뀔 때만 다시 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId, from.lat, from.lng, to.lat, to.lng])

  // 버스 칸에 시간을 알린다: 고른 경로가 있으면 그 경로, 없으면 가장 빠른 것
  useEffect(() => {
    if (status === 'done') onInfo({ status, time: sel !== null && items[sel] ? items[sel].raw.time : Math.min(...items.map((i) => i.raw.time)) })
    else onInfo({ status, message, kind })
    // onInfo는 부모의 setState라 의존성에서 뺀다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, message, kind, sel, items])

  const [more, setMore] = useState<number | null>(null) // 설명을 펼친 카드
  const cur = items[sel ?? 0]
  const choose = (i: number | null) => {
    setSel(i)
    setFitN((n) => n + 1)
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: 'start' }))
  }

  // 지도에 그릴 정보
  useEffect(() => {
    if (!cur) {
      onOverlay(null)
      return
    }
    const markers: RouteOverlay['markers'] = []
    for (const l of cur.legs) {
      if (l.kind !== 'bus') continue
      for (const [t, s] of [['타', l.board], ['내', l.alight]] as const) {
        if (s) markers.push({ lat: s.lat, lng: s.lng, text: t, title: `${t === '타' ? '타는' : '내리는'} 정류장: ${s.name}`, cls: 'rt-m-bus' })
      }
    }
    onOverlay({
      start: from,
      end: to,
      base: null,
      detour: null,
      legs: cur.legs.map((l) => ({ coords: l.coords, kind: l.kind, route: l.kind === 'bus' ? l.leg.route : undefined, lineName: l.kind === 'bus' ? l.leg.lineName : undefined })),
      active: 'detour',
      hits: cur.legs.flatMap((l) => l.hits),
      unresolvedIds: cur.legs.flatMap((l) => l.unresolved),
      markers,
      focus: null,
      fitKey: fitKey.current * 1000 + fitN + fitSeed * 100000,
    })
    // onOverlay는 부모의 setState라 의존성에서 뺀다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, from, to, fitN, fitSeed])

  useEffect(() => () => onOverlay(null), []) // eslint-disable-line react-hooks/exhaustive-deps

  // 휠체어로 타기 어려운 정류장 대신 쓸 수 있는 근처 정류장(팀 조사 평가가 있는 것만 평가를 보여 준다)
  const nearbyAlt = useMemo(
    () => (s: StopInfo) => {
      if (bis.length === 0) return []
      const rate = (id: string) => {
        const e = Object.values(PILOT_STOPS.items).find((x) => x.primary === id)
        return e ? obstacles.find((o) => o.id === e.barrierId)?.rating : undefined
      }
      const seen = new Set<string>()
      return stopsNear([[s.lat, s.lng]], bis, 200)
        .filter((m) => m.stationId !== s.bis?.id && m.name !== s.name && !seen.has(m.name) && !!seen.add(m.name))
        .slice(0, 3)
        .map((m) => ({ ...m, rating: rate(m.stationId) }))
    },
    [bis, obstacles],
  )

  return (
    <div className="rt-sec" aria-live="polite">
      {status === 'loading' && <p className="rf-notice">버스 경로를 찾고 있어요…</p>}
      {status === 'error' && <BusFail message={message} kind={kind} onWalk={onWalk} onRetry={() => void load(!hasStoredTransit(pairId))} />}

      {status === 'done' && cur && (
        <div ref={topRef} className="rt-top">
          {sel !== null && items.length > 1 && (
            <button type="button" className="rt-back" onClick={() => choose(null)}>
              다른 경로 보기
            </button>
          )}
          <ul className="rc-list">
            {items.map((it, i) =>
              sel !== null && i !== sel ? null : (
                <RouteCard
                  key={i}
                  on={sel === i}
                  onPick={() => choose(i)}
                  time={fmtMin(it.raw.time)}
                  badges={
                    <>
                      {i === 0 && <Badge tone="blue">추천</Badge>}
                      <VerdictBadge v={it.verdict} />
                    </>
                  }
                  sub={`걷기 ${fmtDist(it.raw.walkDistance)}${it.raw.fare != null ? ` · ${it.raw.fare.toLocaleString()}원` : ''}`}
                  chips={it.legs.map((l, j) => (
                    <span key={j} className={'tr-chip' + (l.kind === 'bus' ? ' tr-chip-line' : '')} style={l.kind === 'bus' ? { background: busColor(l.leg.route) } : undefined}>
                      {l.kind === 'bus' ? `${l.leg.lineName ? lineLabel(l.leg.lineName) : '버스'}번` : `걷기 ${fmtMin(l.time)}`}
                    </span>
                  ))}
                  foot={
                    sel === null && it.reasons.length > 0 ? (
                      <>
                        <button type="button" className="tr-more" aria-expanded={more === i} onClick={() => setMore(more === i ? null : i)}>
                          {more === i ? '접기' : '자세히 보기'}
                        </button>
                        {more === i && <Sentences as="p" className="tr-why">{it.reasons.join(' · ')}</Sentences>}
                      </>
                    ) : undefined
                  }
                />
              ),
            )}
          </ul>

          {sel !== null && (
            <>
              <Tl>
                {cur.legs.map((l, i) => {
                  if (l.kind === 'walk' && l.distance < 10) return null
                  const isLast = i === cur.legs.length - 1
                  const isFirst = i === 0
                  if (l.kind === 'walk') {
                    const a = isFirst ? '출발지' : l.leg.from.name
                    const b = isLast ? '도착' : l.leg.to.name
                    return (
                      <Fragment key={i}>
                        <TlStep color={WALK_COLOR} title={<>걷기 약 {fmtMin(l.time)} · {fmtDist(l.distance)}{l.detoured && ' (돌아가는 길)'}</>} sub={a === b ? `${a} 근처` : `${a}에서 ${b}까지`} />
                        {[...l.hits]
                          .sort((x, y) => x.atM - y.atM)
                          .map((h) => (
                            <TlHit key={h.o.id} color={WALK_COLOR} h={h} onOpen={onOpenHit} note={l.unresolved.includes(h.o.id) ? ' · 돌아갈 길을 찾지 못했어요' : ''} />
                          ))}
                      </Fragment>
                    )
                  }
                  const color = busColor(l.leg.route)
                  return (
                    <TlStep
                      key={i}
                      color={color}
                      title={`${l.leg.lineName ? lineLabel(l.leg.lineName) : '버스'}번 타기 · ${Math.max(0, (l.leg.stations?.length ?? 1) - 1)}정거장 · 약 ${fmtMin(l.time)}`}
                      sub={`${l.board?.name} → ${l.alight?.name}`}
                    >
                      {l.board &&
                        (l.board.bis ? (
                          <BusArrivals
                            key={`${l.board.bis.id}-${l.leg.lineName}`}
                            compact
                            choices={[{ stationId: l.board.bis.id, name: l.board.bis.name, next: l.board.bis.next }]}
                            lineName={l.leg.lineName}
                            warns={l.board.warns}
                          />
                        ) : (
                          <p className="tl-note">이 정류장은 도착 정보를 볼 수 없어요.</p>
                        ))}
                      {l.board && l.board.warns.some((w) => w.rating === 'X') && <AltBox stop={l.board} alts={nearbyAlt(l.board)} better={items.filter((x, j) => j !== sel && !x.hasXStop)} onPick={choose} items={items} />}
                      {l.alight && l.alight.warns.length > 0 && (
                        <>
                          <p className={'bus-warn ' + (worstOf(l.alight.warns) === 'X' ? 'bus-warn-x' : 'bus-warn-t')} role="alert">
                            <b>{`내리는 정류장(${l.alight.name})${worstOf(l.alight.warns) === 'X' ? '은 휠체어로 내리기 어려워요' : '은 내릴 때 주의가 필요해요'}`}</b>
                            <br />
                            {summarizeNear(l.alight.warns.map((w) => w.name))}
                          </p>
                          {worstOf(l.alight.warns) === 'X' && <AltBox stop={l.alight} alts={nearbyAlt(l.alight)} better={items.filter((x, j) => j !== sel && !x.hasXStop)} onPick={choose} items={items} />}
                        </>
                      )}
                    </TlStep>
                  )
                })}
                <TlStep color="var(--text-sub)" last end title="도착" sub={to.name} />
              </Tl>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function AltBox(props: { stop: StopInfo; alts: { stationId: string; name: string; distM: number; rating?: Obstacle['rating'] }[]; better: AItin[]; items: AItin[]; onPick: (i: number) => void }) {
  const { stop, alts, better, items, onPick } = props
  if (alts.length === 0 && better.length === 0) return null
  return (
    <div className="tr-alt">
      <b>대안</b>
      {better.length > 0 && (
        <p>
          이 정류장을 쓰지 않는 다른 경로가 있어요:{' '}
          {better.map((b) => (
            <button key={items.indexOf(b)} type="button" className="bus-dir" onClick={() => onPick(items.indexOf(b))}>
              {b.legs
                .filter((l) => l.kind === 'bus')
                .map((l) => `${l.leg.lineName}번`)
                .join('→')}{' '}
              경로 보기
            </button>
          ))}
        </p>
      )}
      {alts.length > 0 ? (
        <>
          <p>{stop.name} 근처 200m 안의 다른 정류장이에요(탑승 가능 여부는 따로 확인되지 않았어요).</p>
          <ul className="rt-plain">
            {alts.map((a) => (
              <li key={a.stationId}>
                {a.name} · {a.distM}m · {ratingLabel(a.rating)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        better.length === 0 && <p>근처에 다른 정류장 정보가 없어요.</p>
      )}
    </div>
  )
}
