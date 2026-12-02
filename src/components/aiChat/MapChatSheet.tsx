// 지도 탭 위 대화 시트. 홈 대화와 같은 저장소(useChat)·조각을 쓰고, 틀만 지도 위 시트로 만든다. 물은 말과 닫기는 지도 위 막대(BarrierMap의 AskBar)에 있다.
// 펼친 시트(full)는 지도 아래쪽을 덮고, 접은 시트(peek)는 아래 한 줄만 남겨 지도를 쓸 수 있게 한다.
import { useEffect, useLayoutEffect, useRef } from 'react'
import Icon from '../Icon'
import { ask, newChat, pickFlow, retryLast, useChat } from '../../lib/aiSearch/chatStore'
import { AI_ANSWER_URL } from '../../lib/config'
import { ensureEngineProbe, sheetActions, sheetShown, sheetTurns, useMapSheet } from '../../lib/aiSearch/mapSheet'
import { EXAMPLES } from '../../lib/aiSearch/examples'
import { appFollowups } from '../../lib/aiSearch/appFollow'
import { openGuide } from '../../lib/usageGuide'
import ChatInput from './ChatInput'
import { Reply } from './ChatTurnView'
import FollowChips from './FollowChips'
import LiveStatus from './LiveStatus'
import MapActions from './MapActions'

export default function MapChatSheet({ active, suspended, onRoute }: { active: boolean; suspended: boolean; onRoute: (to: string | null, from: string | null) => void }) {
  const chatOpen = useChat((s) => s.open)
  const turns = useChat((s) => s.turns)
  const busy = useChat((s) => s.busy)
  const asking = useMapSheet((s) => s.asking)
  const mode = useMapSheet((s) => s.mode)
  const shown = sheetShown({ chatOpen, asking, active, suspended })
  const input = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const wasActive = useRef(false)

  // 지도 탭이 보일 때 엔진이 켜져 있는지 알아 둔다(꺼져 있으면 검색 칸의 「물어보기」 줄이 안 보인다)
  useEffect(() => {
    if (active) void ensureEngineProbe(AI_ANSWER_URL)
  }, [active])

  // 지도 탭에서 보인 대화는 지도 시트의 것이 된다(홈 탭을 눌러도 홈을 덮지 않고, 지도로 돌아오면 시트에 남아 있다)
  useLayoutEffect(() => {
    if (active && chatOpen) sheetActions.own()
  }, [active, chatOpen])

  // 다른 화면에서 대화가 열린 채 지도로 오면(예: 홈 대화의 「길찾기 열기」) 지도를 가리지 않게 접은 채로 이어 보인다
  useEffect(() => {
    if (active && !wasActive.current && useChat.getState().open) sheetActions.peek()
    wasActive.current = active
  }, [active])

  const shownTurns = sheetTurns(turns)
  const last = turns[turns.length - 1]
  const working = last?.phase === 'working'
  const full = shown && mode === 'full'

  // 빈 시트가 펼쳐지면 입력으로 포커스(답이 있는 시트를 펼칠 때는 자판이 올라오지 않게 그대로 둔다)
  useEffect(() => {
    if (full && turns.length === 0) input.current?.focus({ preventScroll: true })
  }, [full, turns.length])

  // 새 질문이 생기거나 시트가 펼쳐지면 마지막 턴의 첫머리(질문·첫 문장)가 위에 오게 맞춘다. 답이 흘러나와도 끌어내리지 않는다.
  const count = turns.length
  useLayoutEffect(() => {
    const el = body.current
    const lastTurn = el?.querySelector<HTMLElement>('.ms-turn:last-of-type')
    if (el && lastTurn) el.scrollTop += lastTurn.getBoundingClientRect().top - el.getBoundingClientRect().top
  }, [count, full])

  if (!shown) return null

  const send = (text: string, direct: boolean) => {
    sheetActions.expand()
    void ask(text, { from: 'chat', direct })
  }
  const follow = last?.phase === 'done' && last.final && (last.final.kind === 'answer' || last.final.kind === 'not_found') ? last.final.followups : []
  const appFollow = last?.phase === 'done' && last.app ? appFollowups(last.app, last.q) : []
  const placeholder = !last ? '궁금한 걸 적어 보세요' : working ? '답을 쓰는 중이에요' : last.phase === 'failed' || last.final?.kind === 'out_of_scope' || last.final?.kind === 'not_found' ? '다른 말로 물어보세요' : last.final?.kind === 'clarify' ? '직접 적어도 돼요' : '이어서 물어보세요'

  if (mode === 'peek') {
    return (
      <section className="bm ac-root ac-sheet is-peek" aria-label="AI 검색 대화">
        <button type="button" className="ms-peek" onClick={sheetActions.expand}>
          <span className="ms-peek-bar" aria-hidden="true" />
          <span>{!last ? '물어보기' : working ? '답을 쓰는 중이에요' : '답 보기'}</span>
        </button>
      </section>
    )
  }

  return (
    <section
      className="bm ac-root ac-sheet"
      aria-label="AI 검색 대화"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          sheetActions.peek()
        }
      }}
    >
      <div className="ms-head">
        <button type="button" className="ms-grip" aria-label="대화 접기" onClick={sheetActions.peek}>
          <span aria-hidden="true" />
        </button>
        {count > 0 && (
          <button
            type="button"
            className="ms-new"
            onClick={() => {
              newChat()
              sheetActions.openAsk()
              input.current?.focus({ preventScroll: true })
            }}
          >
            새 대화
          </button>
        )}
      </div>

      {/* 답이 끝났을 때(또는 실패·되묻기일 때) 한 번만 읽히게 숨은 상태 줄 하나만 알린다. 흘러나오는 글자는 읽히지 않는다 */}
      <LiveStatus last={last} />
      <div className="ms-body" ref={body}>
        {count === 0 ? (
          <div className="ms-hello">
            <ul className="ms-ex">
              {EXAMPLES.map((t) => (
                <li key={t}>
                  <button type="button" disabled={busy} onClick={() => send(t, true)}>
                    <Icon name="search" size={18} />
                    <span>{t}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          shownTurns.map((t) => (
            <div key={t.id} className="ms-turn">
              {/* 마지막에 물은 말은 위 막대에 있다 */}
              {t !== last && (
                <p className="ms-q">
                  <span className="sr-only">내 질문 </span>
                  {t.q}
                </p>
              )}
              <Reply turn={t} last={t === last} busy={busy} onPick={(text) => send(text, true)} onRetry={() => void retryLast()} onHelp={openGuide} onFlow={(from, next, label) => { sheetActions.expand(); void pickFlow(from, next, label) }} onOther={(q) => { sheetActions.expand(); void ask(q, { from: 'chat', direct: true, noFlow: true }) }} onRoute={onRoute} renderActions={(a) => <MapActions actions={a} onRoute={(to) => onRoute(to, null)} />} />
            </div>
          ))
        )}
      </div>

      <div className="ms-foot">
        <FollowChips items={appFollow.length ? appFollow : follow} disabled={busy} onPick={(text) => send(text, !appFollow.length)} />
        <ChatInput inputRef={input} placeholder={placeholder} busy={busy} onSend={(text) => send(text, false)} />
      </div>
    </section>
  )
}
