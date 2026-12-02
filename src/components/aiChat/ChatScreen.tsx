// 홈 AI 검색의 대화 화면(전체 화면 겹침). 조각(ChatFirst·ChatTurnView 등)은 props만 받고, 저장소는 여기서만 읽는다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, m, useIsPresent } from 'motion/react'
import Icon from '../Icon'
import { ask, closeChat, newChat, pickFlow, retryLast, useChat } from '../../lib/aiSearch/chatStore'
import { HOME_EXAMPLES } from '../../lib/aiSearch/examples'
import type { Turn } from '../../lib/aiSearch/chatTypes'
import { chatFocusTarget } from '../../lib/aiSearch/chat'
import { appFollowups } from '../../lib/aiSearch/appFollow'
import { calmFor, chatMotion, flyKeyFor, foldPx, originInset, rootMotion } from '../../lib/aiSearch/chatMotion'
import type { Box } from '../../lib/aiSearch/chatMotion'
import { prefersCalm } from '../../lib/viewPrefs'
import ChatFirst from './ChatFirst'
import ChatInput from './ChatInput'
import ChatTurnView from './ChatTurnView'
import FollowChips from './FollowChips'
import LiveStatus from './LiveStatus'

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

const osReduce = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// seed: 홈 검색창에서 글을 치다가 열렸을 때 이미 친 글(첫 화면 입력칸에 채워 둔다)
// origin: 홈 검색창의 지금 자리(열 때와 닫을 때 한 번씩 잰다). 화면은 그 자리에서 펼쳐지고 그 자리로 줄어든다.
// 대화가 비어 있으면 첫 화면(ChatFirst)이 전체를 덮는다. 입력칸은 한 화면에 하나: 첫 화면에서는 파란 윗면 안, 대화에서는 바닥.
export default function ChatScreen({ onHelp, seed, origin }: { onHelp: () => void; seed?: string; origin?: () => Box | null }) {
  const present = useIsPresent()
  const liveTurns = useChat((s) => s.turns)
  const liveBusy = useChat((s) => s.busy)
  // 닫히는 동안에는 닫기 직전의 내용을 그대로 보여 준다(닫는 순간 대화가 비워지므로)
  const kept = useRef({ turns: liveTurns, busy: liveBusy })
  if (present) kept.current = { turns: liveTurns, busy: liveBusy }
  const { turns, busy } = kept.current
  const count = turns.length
  const empty = count === 0
  const input = useRef<HTMLInputElement>(null) // 바닥 입력칸
  const title = useRef<HTMLHeadingElement>(null) // 흰 위 줄 제목
  const firstInput = useRef<HTMLInputElement>(null) // 첫 화면 윗면 입력칸
  const firstTitle = useRef<HTMLHeadingElement>(null) // 첫 화면 큰 제목
  const hero = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const last = turns[count - 1]

  // 움직임 값: 열릴 때 한 번 정한다
  const picked = useRef<number | null>(null) // 첫 화면에서 질문을 시작한 예시 줄의 순서(윗면 입력칸에서 보냈으면 -1, 첫 화면에서 시작하지 않았으면 null)
  const [calm] = useState(() => calmFor(osReduce(), prefersCalm()))
  const mo = useMemo(() => chatMotion(calm, () => picked.current ?? -1, () => foldPx(hero.current?.offsetHeight ?? 0, top.current?.offsetHeight ?? 0)), [calm])
  const measure = () => originInset(origin?.() ?? null, window.innerWidth, window.innerHeight)
  const [openFrom] = useState(measure)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const from = useMemo(() => (present ? openFrom : measure()), [present])
  const root = rootMotion(calm, from)

  // 열려 있는 동안 뒤 화면을 막는다. 닫히기 시작하면 곧바로 풀어서, 부른 쪽이 검색창으로 포커스를 돌려줄 수 있게 한다.
  useEffect(() => {
    if (!present) return
    const el = document.getElementById('root')
    el?.setAttribute('inert', '')
    return () => el?.removeAttribute('inert')
  }, [present])

  // 포커스: 움직임이 끝나기를 기다리지 않는다. 휴대폰에서 눌러 열었거나 예시 줄을 눌렀으면 자판을 올리지 않고 제목에 둔다.
  // 글을 치다가 열렸거나(seed) 윗면 입력칸에서 보냈으면 입력칸으로 이어 준다(자판이 내려가지 않게).
  const opened = useRef(false)
  useEffect(() => {
    if (!present) return
    const typing = !opened.current ? !!seed : !empty && picked.current === -1
    opened.current = true
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    const toInput = chatFocusTarget({ typing, coarse }) === 'input'
    const to = empty ? (toInput ? firstInput.current : firstTitle.current) : toInput ? input.current : title.current
    to?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present, empty])

  useEffect(() => {
    if (!present) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      closeChat()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [present])

  // 새 질문을 보내면 맨 아래로 내려간다(위로 올려 보던 중이어도)
  useLayoutEffect(() => {
    stick.current = true
  }, [count])
  // 새 내용이 오면 따라 내려간다. 사용자가 위로 올려 보고 있으면 끌어내리지 않는다.
  useLayoutEffect(() => {
    const el = body.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [turns])

  const pick = (text: string) => void ask(text, { from: 'chat', direct: true })
  // 첫 화면의 예시 줄: 누른 줄이 내 말풍선으로 날아가도록 순서를 적어 둔다
  const pickExample = (i: number) => {
    picked.current = i
    pick(HOME_EXAMPLES[i])
  }
  // 첫 화면의 윗면 입력칸: 입력칸이 내 말풍선으로 날아간다
  const sendFirst = (text: string) => {
    picked.current = -1
    void ask(text, { from: 'chat' })
  }
  const send = (text: string) => void ask(text, { from: 'chat' })
  const flyKey = flyKeyFor(calm, picked.current, HOME_EXAMPLES)
  const follow = last?.phase === 'done' && last.final && (last.final.kind === 'answer' || last.final.kind === 'not_found') ? last.final.followups : []
  // 앱 카드로 끝난 답 아래의 꼬리 칩: 앱 자료가 답하는 문장이라 분류부터 거쳐 묻는다
  const appFollow = last?.phase === 'done' && last.app ? appFollowups(last.app, last.q) : []

  return createPortal(
    <>
      <m.div className="ac-scrim" aria-hidden="true" {...mo.scrim} />
      <m.div className={'bm ac-root' + (empty ? ' is-first' : '')} role="dialog" aria-modal="true" aria-label="AI 검색" {...root} style={present ? undefined : { pointerEvents: 'none' }}>
        {/* 첫 화면: 아래 대화 화면을 덮는다. 먼저 그려 두어, 걷힐 때 날아가는 말풍선이 그 위로 보인다. */}
        <AnimatePresence>
          {empty && (
            <ChatFirst key="first" mo={mo} busy={busy} seed={seed} onPick={pickExample} onSend={sendFirst} onClose={closeChat} titleRef={firstTitle} inputRef={firstInput} heroRef={hero} />
          )}
        </AnimatePresence>

        {/* 흰 위 줄은 움직이지 않는다: 파란 윗면이 접히면 그 밑에서 드러난다 */}
        <header className="ac-top" ref={top} inert={empty}>
          <button type="button" className="ac-back" aria-label="닫기" onClick={closeChat}>
            <Icon name="chevL" size={20} />
          </button>
          <h2 className="ac-title" ref={title} tabIndex={-1}>이의있음! AI 검색</h2>
          {!empty && (
            <button type="button" className="ac-new" onClick={() => { picked.current = null; newChat() }}>새 대화</button>
          )}
        </header>

        {/* 흘러나오는 글자를 하나씩 읽지 않게, 답이 끝났을 때(또는 실패·되묻기일 때) 숨은 상태 줄 하나만 한 번 알린다 */}
        <LiveStatus last={last} />
        <m.div
          className="ac-body"
          ref={body}
          layoutScroll
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX
          }}
        >
          <AnimatePresence>
            {!empty && (
              <m.div key="list" className="ac-list" {...mo.list}>
                {turns.map((t, i) => (
                  <ChatTurnView
                    key={t.id}
                    turn={t}
                    last={i === count - 1}
                    busy={busy}
                    mo={mo}
                    flyKey={i === 0 ? flyKey : undefined}
                    onPick={pick}
                    onRetry={() => void retryLast()}
                    onFlow={(from, next, label) => void pickFlow(from, next, label)}
                    onOther={(q) => void ask(q, { from: 'chat', direct: true, noFlow: true })}
                    // 이용 안내는 홈 화면에서 열리므로 대화를 먼저 닫는다
                    onHelp={() => { closeChat(); onHelp() }}
                  />
                ))}
                {/* 이어 묻기 말풍선: 마지막 답 카드 바로 아래, 대화 흐름 안(오른쪽 정렬) */}
                <FollowChips bubble items={appFollow.length ? appFollow : follow} disabled={busy} onPick={appFollow.length ? (t) => void ask(t, { from: 'chat' }) : pick} />
              </m.div>
            )}
          </AnimatePresence>
        </m.div>

        {!empty && (
          <m.footer className="ac-foot" {...mo.foot}>
            <ChatInput inputRef={input} placeholder={placeholderFor(last)} busy={busy} onSend={send} />
          </m.footer>
        )}
      </m.div>
    </>,
    document.body,
  )
}
