// 동행지도의 위 막대(장소·길찾기·질문)와, 장소를 골랐을 때·출발을 모를 때의 아래 시트. 상태는 lib/routing/mapFlow.ts가 정한다.
import type { ReactNode } from 'react'
import type { View } from '../lib/routing/mapFlow.ts'
import Icon from './Icon'
import { Sentences } from './Sentences'
import SheetHandle from './SheetHandle'

/** 위 막대: 글(누르면 바꾸기) + ×. 입력칸이 아니다 */
export function FlowBar({ view, onEdit, onSwap, onBack }: { view: View; onEdit: (which: 'place' | 'from' | 'to') => void; onSwap: () => void; onBack: () => void }) {
  return (
    <div className={'hm-search mf-bar' + (view.screen === 'place' ? '' : ' mf-bar-route')}>
      {view.screen === 'place' && (
        <button type="button" className="mf-bar-t" aria-label={`${view.place?.name}, 다른 장소 찾기`} onClick={() => onEdit('place')}>
          {view.place?.name}
        </button>
      )}
      {view.screen === 'start' && (
        <button type="button" className="mf-bar-t" aria-label={`${view.to?.name}까지, 도착 바꾸기`} onClick={() => onEdit('to')}>
          {view.to?.name}까지
        </button>
      )}
      {view.screen === 'route' && (
        <>
          <span className="mf-bar-ends">
            <button type="button" className="mf-bar-end" aria-label={`출발 ${view.from?.name}, 바꾸기`} onClick={() => onEdit('from')}>
              <span>{view.from?.name}</span>
            </button>
            <i aria-hidden="true">→</i>
            <button type="button" className="mf-bar-end mf-bar-to" aria-label={`도착 ${view.to?.name}, 바꾸기`} onClick={() => onEdit('to')}>
              <span>{view.to?.name}</span>
            </button>
          </span>
          <button type="button" className="hm-search-x" aria-label="출발·도착 바꾸기" onClick={onSwap}>
            <Icon name="swap" size={20} />
          </button>
        </>
      )}
      <button type="button" className="hm-search-x" aria-label={view.screen === 'place' ? '장소 닫기' : '길찾기 닫기'} onClick={onBack}>
        <Icon name="close" size={20} />
      </button>
    </div>
  )
}

/** 위 막대: 물은 말 한 줄(아직 없으면 「질문하기」) + × */
export function AskBar({ q, onClose }: { q?: string; onClose: () => void }) {
  return (
    <div className={'hm-search mf-bar' + (q ? '' : ' mf-bar-ask')}>
      <p className="mf-bar-t">
        {q && <span className="sr-only">내 질문 </span>}
        {q ?? '질문하기'}
      </p>
      <button type="button" className="hm-search-x" aria-label="대화 닫기" onClick={onClose}>
        <Icon name="close" size={20} />
      </button>
    </div>
  )
}

/** 두 칸 타일 하나: 아이콘 위, 글자 아래 */
function Tile({ icon, children, on, row, ...rest }: { icon: string; children: ReactNode; on?: boolean; row?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={'mf-tile' + (on ? ' on' : '') + (row ? ' mf-tile-row' : '')} {...rest}>
      <Icon name={icon} size={20} />
      <span>{children}</span>
    </button>
  )
}

type SheetProps = {
  view: View
  hidden: boolean
  /** 지금 있는 곳을 찾는 중인지, 못 찾았을 때의 안내 */
  here: { busy: boolean; msg: string }
  /** 「내 위치」 버튼이 실패했을 때의 안내 */
  locFail: string
  onBack: () => void
  onRole: (role: 'from' | 'to') => void
  onHere: () => void
  onPickMap: () => void
  onType: () => void
  locate: ReactNode
}

export default function MapFlowSheet({ view, hidden, here, locFail, onBack, onRole, onHere, onPickMap, onType, locate }: SheetProps) {
  if (view.screen !== 'place' && view.screen !== 'start') return null
  const start = view.screen === 'start'
  const msg = (start && here.msg) || locFail
  const msgLine = msg && (
    <Sentences as="p" className="mf-msg" role="alert">
      {msg}
    </Sentences>
  )
  return (
    <section key={view.screen} className="mf-sheet" data-sheet hidden={hidden} aria-label={start ? '출발 고르기' : '고른 장소'}>
      {locate}
      <SheetHandle onDown={onBack} />
      {start ? (
        <>
          <h2 className="mf-title" tabIndex={-1}>어디서 출발하세요?</h2>
          <div className="mf-tiles">
            <Tile icon="target" on disabled={here.busy} onClick={onHere}>
              {here.busy ? '찾고 있어요…' : '지금 있는 곳'}
            </Tile>
            <Tile icon="map" onClick={onPickMap}>
              지도에서 고르기
            </Tile>
          </div>
          {msgLine}
          <button type="button" className="mf-line" onClick={onType}>
            직접 적기
          </button>
        </>
      ) : (
        <>
          <h2 className="mf-title" tabIndex={-1}>{view.place?.name}</h2>
          <div className="mf-tiles">
            <Tile icon="target" row onClick={() => onRole('from')}>
              출발
            </Tile>
            <Tile icon="route" row on onClick={() => onRole('to')}>
              도착
            </Tile>
          </div>
          {msgLine}
        </>
      )}
    </section>
  )
}
