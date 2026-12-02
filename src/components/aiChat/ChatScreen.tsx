// 홈 AI 검색의 대화 화면(전체 화면 겹침). 조각(ChatTurnView 등)은 props만 받고, 저장소는 여기서만 읽는다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, m, useIsPresent } from 'motion/react'
import Icon from '../Icon'
import { ask, closeChat, newChat, retryLast, useChat } from '../../lib/aiSearch/chatStore'
import { EXAMPLES } from '../../lib/aiSearch/examples'
import type { Turn } from '../../lib/aiSearch/chatTypes'
import { chatFocusTarget } from '../../lib/aiSearch/chat'
import { calmFor, chatMotion, firstRiseY, flyId, originInset, roadPath, rootMotion, townTiles } from '../../lib/aiSearch/chatMotion'
import type { Box, ChatMotion } from '../../lib/aiSearch/chatMotion'
import { SPRING, TAP } from '../../lib/motionTokens'
import { prefersCalm } from '../../lib/viewPrefs'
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

const TILES = townTiles()
const ROADS = roadPath(TILES)
// 예시 버튼의 모서리(말풍선으로 날아갈 때 모서리가 찌그러지지 않게 값으로 준다)
const PILL = { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderBottomRightRadius: 28, borderBottomLeftRadius: 28 }
const osReduce = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// 빈 첫 화면 배경: 북구 동네 느낌의 연한 그림(블록·길·횡단보도·파란 길과 핀). 색은 토큰만 쓴다.
// 블록이 차례로 떠오르고, 파란 길이 그려지고, 핀이 떨어져 꽂힌다(값은 chatMotion).
function TownArt({ mo }: { mo: ChatMotion }) {
  return (
    <m.div className="ac-town" aria-hidden="true" variants={mo.town}>
      <svg viewBox="-195 -150 390 400" preserveAspectRatio="xMidYMin slice" focusable="false">
        {TILES.map((t) => (
          <m.g key={t.x + ' ' + t.y} variants={mo.block} custom={t.order}>
            <rect x={t.x + 13} y={t.y + 13} width="124" height="164" rx="10" className="t-block" />
          </m.g>
        ))}
        <m.path d={ROADS} fill="none" className="t-road" strokeWidth="1.5" strokeDasharray="7 7" variants={mo.roads} />
        <m.g className="t-mark" variants={mo.roads}>
          <g transform="translate(40 105)"><rect x="-11" y="-8" width="3" height="16" rx="1" /><rect x="-5.5" y="-8" width="3" height="16" rx="1" /><rect x="0" y="-8" width="3" height="16" rx="1" /><rect x="5.5" y="-8" width="3" height="16" rx="1" /><rect x="11" y="-8" width="3" height="16" rx="1" /></g>
          <g transform="translate(-40 190)"><rect x="-8" y="-11" width="16" height="3" rx="1" /><rect x="-8" y="-5.5" width="16" height="3" rx="1" /><rect x="-8" y="0" width="16" height="3" rx="1" /><rect x="-8" y="5.5" width="16" height="3" rx="1" /><rect x="-8" y="11" width="16" height="3" rx="1" /></g>
          <circle cx="70" cy="55" r="6" /><circle cx="100" cy="95" r="6" /><circle cx="120" cy="45" r="6" /><circle cx="-60" cy="60" r="6" /><circle cx="-90" cy="110" r="6" />
        </m.g>
        <m.path d="M 190 470 L 190 210 Q 190 190 170 190 L -90 190 Q -110 190 -110 170 L -110 20 Q -110 0 -90 0 L 0 0" fill="none" className="t-route" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" variants={mo.route} />
        <m.g variants={mo.pin}>
          <path d="M0 0C0 0 -19 -26.7 -19 -53a19 19 0 0 1 38 0C19 -26.7 0 0 0 0Z" className="t-pin" />
          <circle cx="0" cy="-53" r="7" className="t-pin-dot" />
        </m.g>
      </svg>
    </m.div>
  )
}

// seed: 홈 검색창에서 글을 치다가 열렸을 때 이미 친 글(입력칸에 채워 둔다)
// origin: 홈 검색창의 지금 자리(열 때와 닫을 때 한 번씩 잰다). 화면은 그 자리에서 펼쳐지고 그 자리로 줄어든다.
export default function ChatScreen({ onHelp, seed, origin }: { onHelp: () => void; seed?: string; origin?: () => Box | null }) {
  const present = useIsPresent()
  const liveTurns = useChat((s) => s.turns)
  const liveBusy = useChat((s) => s.busy)
  // 닫히는 동안에는 닫기 직전의 내용을 그대로 보여 준다(닫는 순간 대화가 비워지므로)
  const kept = useRef({ turns: liveTurns, busy: liveBusy })
  if (present) kept.current = { turns: liveTurns, busy: liveBusy }
  const { turns, busy } = kept.current
  const input = useRef<HTMLInputElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  // 휴대폰에서 눌러 열면 자판을 올리지 않는다(예시 질문을 가리지 않게). 글을 치다가 열렸으면 입력칸으로.
  const focusStart = (typing: boolean) => {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    const to = chatFocusTarget({ typing, coarse }) === 'input' ? input.current : title.current
    to?.focus({ preventScroll: true })
  }
  const body = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const last = turns[turns.length - 1]

  // 움직임 값: 열릴 때 한 번 정한다
  const picked = useRef(-1) // 질문을 시작한 예시 버튼의 순서(입력칸에서 보냈으면 -1)
  const [calm] = useState(() => calmFor(osReduce(), prefersCalm()))
  const mo = useMemo(() => chatMotion(calm, () => picked.current), [calm])
  const measure = () => originInset(origin?.() ?? null, window.innerWidth, window.innerHeight)
  const [openFrom] = useState(measure)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const from = useMemo(() => (present ? openFrom : measure()), [present])
  const root = rootMotion(calm, from)

  // 열려 있는 동안 뒤 화면을 막고 입력으로 포커스를 옮긴다. 움직임이 끝나기를 기다리지 않는다.
  // 닫히기 시작하면 곧바로 풀어서, 부른 쪽이 검색창으로 포커스를 돌려줄 수 있게 한다.
  useEffect(() => {
    if (!present) return
    const el = document.getElementById('root')
    el?.setAttribute('inert', '')
    focusStart(!!seed)
    return () => el?.removeAttribute('inert')
  }, [present])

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
  // 첫 화면의 예시 버튼: 누른 버튼이 내 말풍선으로 날아가도록 순서를 적어 둔다
  const pickExample = (i: number) => {
    picked.current = i
    pick(EXAMPLES[i])
  }
  const send = (text: string) => {
    if (count === 0) picked.current = -1
    void ask(text, { from: 'chat' })
  }
  const flyKey = !calm && picked.current >= 0 ? flyId(EXAMPLES[picked.current]) : undefined
  const follow = last?.phase === 'done' && last.final && (last.final.kind === 'answer' || last.final.kind === 'not_found') ? last.final.followups : []

  return createPortal(
    <>
      <m.div className="ac-scrim" aria-hidden="true" {...mo.scrim} />
      <m.div className="bm ac-root" role="dialog" aria-modal="true" aria-label="AI 검색" {...root} style={present ? undefined : { pointerEvents: 'none' }}>
        <m.header className="ac-top" {...mo.top}>
          <button type="button" className="ac-back" aria-label="닫기" onClick={closeChat}>
            <Icon name="chevL" size={20} />
          </button>
          <h2 className="ac-title" ref={title} tabIndex={-1}>이의있음! AI 검색</h2>
          {count > 0 && (
            <button type="button" className="ac-new" onClick={() => { picked.current = -1; newChat(); focusStart(false) }}>새 대화</button>
          )}
        </m.header>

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
            {count === 0 ? (
              <m.div key="empty" className="ac-empty" variants={mo.empty} initial="hide" animate="show" exit="out">
                <TownArt mo={mo} />
                <div className="ac-hello">
                  <m.h3 variants={mo.title}>무엇이 필요하세요?</m.h3>
                  <ul className="ac-ex">
                    {EXAMPLES.map((t, i) => (
                      <m.li key={t} variants={mo.ex} custom={i}>
                        <m.button
                          type="button"
                          className="mt"
                          disabled={busy}
                          layoutId={calm ? undefined : flyId(t)}
                          style={PILL}
                          whileTap={{ scale: TAP }}
                          transition={{ ...SPRING.press, ...(mo.fly ?? {}) }}
                          onClick={() => pickExample(i)}
                        >
                          {t}
                        </m.button>
                      </m.li>
                    ))}
                  </ul>
                </div>
              </m.div>
            ) : (
              <m.div key="list" className="ac-list" {...mo.list}>
                {turns.map((t, i) => (
                  <ChatTurnView
                    key={t.id}
                    turn={t}
                    last={i === count - 1}
                    busy={busy}
                    mo={mo}
                    flyKey={i === 0 ? flyKey : undefined}
                    // 첫 질문은 바닥 입력칸 바로 위에서부터 올라온다
                    riseY={i === 0 && body.current ? firstRiseY(body.current.clientHeight) : undefined}
                    onPick={pick}
                    onRetry={() => void retryLast()}
                    // 이용 안내는 홈 화면에서 열리므로 대화를 먼저 닫는다
                    onHelp={() => { closeChat(); onHelp() }}
                  />
                ))}
              </m.div>
            )}
          </AnimatePresence>
        </m.div>

        <m.footer className="ac-foot" {...mo.foot}>
          <FollowChips items={follow} disabled={busy} onPick={pick} />
          <ChatInput inputRef={input} initial={seed} placeholder={placeholderFor(last)} busy={busy} onSend={send} />
        </m.footer>
      </m.div>
    </>,
    document.body,
  )
}
