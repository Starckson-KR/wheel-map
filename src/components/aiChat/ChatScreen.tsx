// 홈 AI 검색의 대화 화면(전체 화면 겹침). 조각(ChatTurnView 등)은 props만 받고, 저장소는 여기서만 읽는다.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon'
import { ask, closeChat, newChat, retryLast, useChat } from '../../lib/aiSearch/chatStore'
import type { Turn } from '../../lib/aiSearch/chatTypes'
import ChatInput from './ChatInput'
import ChatTurnView from './ChatTurnView'
import FollowChips from './FollowChips'

const EXAMPLES = ['휠체어로 병원 갈 때 차를 부를 수 있나요?', '장애인 주차표지는 어디서 신청해요?', '경사로가 막혔는데 어디에 알려요?']

// 맨 아래에서 이만큼 안쪽이면 「맨 아래를 보고 있다」로 친다
const STICK_PX = 48

function placeholderFor(last: Turn | undefined): string {
  if (!last) return '궁금한 걸 적어 보세요'
  if (last.phase === 'working') return '답을 쓰는 중이에요'
  if (last.phase === 'failed') return '다른 말로 물어보세요'
  if (last.app || !last.final) return '이어서 물어보세요'
  if (last.final.kind === 'answer') return '이어서 물어보세요'
  if (last.final.kind === 'clarify') return '직접 적어도 돼요'
  return '다른 말로 물어보세요'
}

export default function ChatScreen({ onHelp }: { onHelp: () => void }) {
  const turns = useChat((s) => s.turns)
  const busy = useChat((s) => s.busy)
  const input = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const last = turns[turns.length - 1]
  const working = last?.phase === 'working'

  // 열려 있는 동안 뒤 화면을 막고 입력으로 포커스를 옮긴다(닫힌 뒤 포커스 복귀는 부른 쪽이 한다)
  useEffect(() => {
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    input.current?.focus({ preventScroll: true })
    return () => root?.removeAttribute('inert')
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      closeChat()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 새 질문을 보내면 맨 아래로 내려간다(위로 올려 보던 중이어도)
  const count = turns.length
  useLayoutEffect(() => {
    stick.current = true
  }, [count])
  // 새 내용이 오면 따라 내려간다. 사용자가 위로 올려 보고 있으면 끌어내리지 않는다.
  useLayoutEffect(() => {
    const el = body.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [turns])

  const pick = (text: string) => void ask(text, { from: 'chat', direct: true })
  const follow = last?.phase === 'done' && last.final && (last.final.kind === 'answer' || last.final.kind === 'not_found') ? last.final.followups : []

  return createPortal(
    <div className="bm ac-root" role="dialog" aria-modal="true" aria-label="AI 검색">
      <header className="ac-top">
        <button type="button" className="ac-back" aria-label="닫기" onClick={closeChat}>
          <Icon name="chevL" size={20} />
        </button>
        <h2 className="ac-title">이의있음! AI 검색</h2>
        {count > 0 && (
          <button type="button" className="ac-new" onClick={() => { newChat(); input.current?.focus({ preventScroll: true }) }}>새 대화</button>
        )}
      </header>

      {/* 흘러나오는 글자를 하나씩 읽지 않게, 답이 끝난 뒤 한 번에 알린다(aria-busy) */}
      <div
        className="ac-body"
        ref={body}
        aria-live="polite"
        aria-busy={working}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX
        }}
      >
        {count === 0 ? (
          <div className="ac-hello">
            <h3>무엇이 필요하세요?</h3>
            <p className="ac-sub">행정·복지·이동에 관한 걸 공공 사이트에서 찾아 드려요.</p>
            <ul className="ac-ex">
              {EXAMPLES.map((t) => (
                <li key={t}>
                  <button type="button" disabled={busy} onClick={() => pick(t)}>{t}</button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="ac-list">
            {turns.map((t, i) => (
              <ChatTurnView
                key={t.id}
                turn={t}
                last={i === count - 1}
                busy={busy}
                onPick={pick}
                onRetry={() => void retryLast()}
                // 이용 안내는 홈 화면에서 열리므로 대화를 먼저 닫는다
                onHelp={() => { closeChat(); onHelp() }}
              />
            ))}
          </div>
        )}
      </div>

      <footer className="ac-foot">
        <FollowChips items={follow} disabled={busy} onPick={pick} />
        <ChatInput inputRef={input} placeholder={placeholderFor(last)} busy={busy} onSend={(text) => void ask(text, { from: 'chat' })} />
        <p className="ac-cap">{count === 0 ? '대화는 저장되지 않고, 닫으면 사라져요.' : 'AI 답은 틀릴 수 있어요. 출처에서 확인해 주세요.'}</p>
      </footer>
    </div>,
    document.body,
  )
}
