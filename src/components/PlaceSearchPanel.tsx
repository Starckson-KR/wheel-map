import { useEffect, useRef, useState } from 'react'
import { keywordSearch } from '../lib/kakao'
import { searchDelay } from '../lib/routing/searchUi.ts'
import { makeLatest, searchView, type SearchStatus } from '../lib/routing/searchState.ts'
import { exactMatch, nameFirst, shortPlace, type Want } from '../lib/routing/mapFlow.ts'
import type { DemoPair, Place } from '../lib/routing/provider.ts'
import { Sentences } from './Sentences'
import Icon from './Icon'
import RecommendList from './RecommendList'
import { useMapSheet } from '../lib/aiSearch/mapSheet'
import { SEARCH_CHIPS, showAskChips } from '../lib/aiSearch/examples'

type Props = {
  k: typeof kakao | null
  query: string
  want: Want
  /** 검색어와 이름이 똑같은 곳이 하나면 바로 고른다. 없으면 onNoMatch를 부르고 목록에서 고르게 둔다 */
  auto: boolean
  onNoMatch: () => void
  onPlace: (p: Place) => void
  /** 추천 경로(출발·도착이 다 비어 있을 때만) */
  onPair?: (p: DemoPair) => void
  /** 출발을 고를 때: 현재 위치·지도에서 선택. 장소·도착을 고를 때: 지도에서 선택(글자가 없을 때) */
  here: { busy: boolean; msg: string }
  onHere: () => void
  onPickMap: () => void
  /** 질문으로 물어보기(AI 답변 시트). 답변 엔진이 켜져 있고 글자가 있을 때만 줄이 보인다 */
  onAsk?: (q: string) => void
}

const FOUND_MAX = 45 // 받아 온 것을 모두 살펴 이름이 같은 곳을 위로 올린 뒤
const SHOWN = 8 // 이만큼만 보인다
const toPlace = (p: kakao.maps.services.PlaceResult): Place => ({ name: shortPlace(p.place_name), lat: Number(p.y), lng: Number(p.x), address: p.road_address_name || p.address_name })

/** 위쪽 검색창 아래의 전체 화면 목록(카카오 JS SDK). 장소가 먼저, 물어보기는 맨 아래. 입력이 비면 추천 경로 */
export default function PlaceSearchPanel({ k, query, want, auto, onNoMatch, onPlace, onPair, here, onHere, onPickMap, onAsk }: Props) {
  const engineOn = useMapSheet((s) => s.engine === 'on')
  const [status, setStatus] = useState<SearchStatus>('idle')
  const [items, setItems] = useState<kakao.maps.services.PlaceResult[]>([])
  const [outside, setOutside] = useState(false)
  const gate = useRef(makeLatest())
  const first = useRef(true) // 처음 찾을 때만 기다리지 않는다
  const autoRef = useRef(auto)
  autoRef.current = auto

  useEffect(() => {
    const g = gate.current
    const delay = searchDelay(query, first.current)
    if (delay === null) {
      g.cancel()
      setItems([])
      setStatus('idle')
      return
    }
    if (!k) {
      // 지도 SDK가 아직 오는 중이면 찾는 중으로 두고, 10초가 지나도 없을 때만 실패로 알린다
      setItems([])
      setStatus('loading')
      const w = setTimeout(() => setStatus('error'), 10000)
      return () => clearTimeout(w)
    }
    first.current = false
    setStatus('loading')
    const t = setTimeout(async () => {
      const my = g.next()
      const r = await keywordSearch(k, query.trim(), FOUND_MAX)
      if (!g.isCurrent(my)) return // 그 사이에 더 새로 입력했으면 옛 결과는 버린다
      const hit = autoRef.current && r.status === 'ok' && !r.outsideBukgu ? exactMatch(query, r.items) : null
      if (hit) return onPlace(toPlace(hit))
      if (autoRef.current) onNoMatch()
      if (r.status === 'ok') {
        setItems(nameFirst(query, r.items).slice(0, SHOWN))
        setOutside(r.outsideBukgu)
        setStatus('ok')
      } else {
        setItems([])
        setStatus(r.status === 'empty' ? 'empty' : 'error')
      }
    }, delay)
    return () => {
      clearTimeout(t)
      g.cancel() // 이미 보낸 옛 요청의 응답은 버린다
    }
    // 부모가 주는 함수는 그릴 때마다 새로 만들어지므로 글자·지도가 바뀔 때만 다시 찾는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, k])

  const view = searchView(query, status, items.length)
  const q = query.trim()
  const mapRow = (
    <li>
      <button type="button" className="ps-row ps-ic" onClick={onPickMap}>
        <i aria-hidden="true"><Icon name="map" size={18} /></i>
        <span className="ps-name">지도에서 선택</span>
      </button>
    </li>
  )

  // 입력이 빈 화면의 예시 질문 칩(누르면 그 문장으로 「물어보기」)
  const chips = showAskChips(engineOn, !!onAsk, view) && (
    <div className="ps-chips" role="group" aria-label="예시 질문">
      {SEARCH_CHIPS.map((t) => (
        <button key={t} type="button" className="ps-chip" onClick={() => onAsk?.(t)}>
          <Icon name="message" size={16} />
          <span>{t}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="ps" id="map-search-results" role="region" aria-label="장소 검색 결과" aria-live="polite">
      {want === 'from' && (
        <ul className="ps-list ps-sep">
          <li>
            <button type="button" className="ps-row ps-ic" disabled={here.busy} onClick={onHere}>
              <i aria-hidden="true"><Icon name="target" size={18} /></i>
              <span className="ps-name">{here.busy ? '찾고 있어요…' : '현재 위치'}</span>
            </button>
          </li>
          {mapRow}
        </ul>
      )}
      {want === 'from' && here.msg && <Sentences as="p" className="ps-note" role="alert">{here.msg}</Sentences>}
      {view === 'recommend' && onPair && <RecommendList onPair={onPair} />}
      {view === 'recommend' && want !== 'from' && <ul className="ps-list">{mapRow}</ul>}
      {chips}
      {view === 'loading' && <p className="ps-note" role="status">찾고 있어요…</p>}
      {view === 'empty' && <Sentences as="p" className="ps-note">검색 결과가 없어요.</Sentences>}
      {view === 'error' && <Sentences as="p" className="ps-note" role="alert">검색하지 못했어요. 잠시 뒤에 다시 해 주세요.</Sentences>}
      {view === 'results' && (
        <>
          {outside && <p className="ps-note">광주 북구 밖의 결과예요.</p>}
          <ul className="ps-list">
            {items.map((p) => (
              <li key={p.id}>
                <button type="button" className="ps-row ps-ic" onClick={() => onPlace(toPlace(p))}>
                  <i aria-hidden="true"><Icon name="map" size={18} /></i>
                  <span className="ps-two">
                    <span className="ps-name">{shortPlace(p.place_name)}</span>
                    <span className="ps-addr">{p.road_address_name || p.address_name}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {onAsk && engineOn && q && (
        <button type="button" className="ps-row ps-ic ps-ask" onClick={() => onAsk(q)}>
          <i aria-hidden="true"><Icon name="search" size={18} /></i>
          <span className="ps-name">{q} 물어보기</span>
        </button>
      )}
    </div>
  )
}
