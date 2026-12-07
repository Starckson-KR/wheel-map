// 홈 대화의 빈 첫 화면(시안 B ①): 파란 윗면(← 이의있음!, 큰 제목, 검색 입력칸) + 흰 아랫면(예시 질문 줄).
// 대화 화면(ChatScreen) 위를 덮고 있다가 첫 질문을 보내면 걷힌다. 움직임 값은 chatMotion에서 받는다.
import { useId, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { m, useIsPresent } from 'motion/react'
import { Sentences } from '../Sentences'
import Icon from '../Icon'
import { useSpeechInput } from './useSpeechInput'
import { HOME_EXAMPLES } from '../../lib/aiSearch/examples'
import { MAX_QUESTION_CHARS, hasPersonalInfo } from '../../lib/aiSearch/validate'
import { ASK_FLY, flyId } from '../../lib/aiSearch/chatMotion'
import type { ChatMotion } from '../../lib/aiSearch/chatMotion'
import { SPRING, TAP } from '../../lib/motionTokens'

// 말풍선으로 날아갈 때 모서리가 찌그러지지 않게 값으로 준다(aichat.css의 .ac-ask·.ac-row와 같다)
const ASK_R = { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 18, borderBottomLeftRadius: 18 }
const ROW_R = { borderTopLeftRadius: 12, borderTopRightRadius: 12, borderBottomRightRadius: 12, borderBottomLeftRadius: 12 }

// 시안 B ①에서 뺀 설명 두 줄(11/30 사용자 결정). true로 바꾸면 시안의 자리·간격 그대로 다시 나온다.
const SHOW_NOTES: boolean = false

// 시안의 선 아이콘 그대로. 크기만 시안(20px·16px)보다 한 단계 키워 쓴다(22px·18px)
const Line = ({ d, size = 20, children }: { d?: string; size?: number; children?: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {d ? <path d={d} /> : children}
  </svg>
)

type Props = {
  mo: ChatMotion
  busy: boolean
  /** 홈 검색창에서 치다가 넘어온 글 */
  seed?: string
  onPick: (i: number) => void
  onSend: (text: string) => void
  onClose: () => void
  titleRef: Ref<HTMLHeadingElement>
  inputRef: Ref<HTMLInputElement>
  heroRef: Ref<HTMLDivElement>
}

export default function ChatFirst({ mo, busy, seed = '', onPick, onSend, onClose, titleRef, inputRef, heroRef }: Props) {
  const present = useIsPresent()
  const [q, setQ] = useState(seed)
  const hintId = useId()
  const personal = hasPersonalInfo(q)
  const off = busy // 시안대로 검색 버튼은 늘 파랗다(보내는 중에만 회색)
  const sp = useSpeechInput(q, setQ, MAX_QUESTION_CHARS, busy)
  const fly = mo.fly ? { ...SPRING.press, ...mo.fly } : undefined
  return (
    <m.div className="ac-first" variants={mo.first} initial="hide" animate="show" exit="out" style={present ? undefined : { pointerEvents: 'none' }}>
      <m.div className="ac-hero" ref={heroRef} variants={mo.hero}>
        <m.div className="ac-hero-bg" aria-hidden="true" variants={mo.heroBg} />
        <m.div className="ac-hbar" variants={mo.bar}>
          <button type="button" className="ac-hback" aria-label="닫기" onClick={onClose}>
            <Line d="M15 5l-7 7 7 7" size={22} />
          </button>
          <span>이의있음!</span>
        </m.div>
        <m.h2 className="ac-big" ref={titleRef} tabIndex={-1} variants={mo.title}>
          필요한 걸<br />말씀해 주세요
        </m.h2>
        {SHOW_NOTES && <m.p className="ac-sub" variants={mo.title}>공공 사이트에서 찾아 한 장으로 정리해요.</m.p>}
      </m.div>

      <m.div className="ac-fsheet" variants={mo.sheet}>
        <m.div className="ac-ask-w" variants={mo.ask}>
          <m.form
            className="ac-ask"
            layoutId={mo.fly ? ASK_FLY : undefined}
            style={ASK_R}
            transition={mo.fly ?? undefined}
            onSubmit={(e) => {
              e.preventDefault()
              if (off || !q.trim()) return
              sp.stop()
              onSend(q)
            }}
          >
            {/* 글자 16px: iOS가 입력할 때 화면을 확대하지 않게 */}
            <input
              ref={inputRef}
              type="text"
              className="ac-ask-in"
              value={q}
              maxLength={MAX_QUESTION_CHARS}
              enterKeyHint="search"
              autoComplete="off"
              aria-label="질문 입력"
              aria-describedby={personal ? hintId : undefined}
              placeholder="예: 휠체어로 병원 가야 해요"
              onChange={(e) => {
                setQ(e.target.value)
                if (sp.error) sp.clearError()
              }}
            />
            {sp.supported && (
              <button
                type="button"
                className={'ac-mic ac-mic-lg' + (sp.listening ? ' on' : '')}
                aria-label={sp.listening ? '듣기 멈추기' : '말로 입력'}
                aria-pressed={sp.listening}
                disabled={busy}
                onClick={sp.toggle}
              >
                <Icon name={sp.listening ? 'stopSq' : 'mic'} size={22} />
              </button>
            )}
            {/* 시안 B 그대로 늘 파랑. 빈칸에서 누르면 아무 일도 없다 */}
            <button type="submit" className={'ac-ask-go' + (off ? ' off' : '')} aria-label="검색" disabled={off}>
              <Line size={22}>
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16 16l4.5 4.5" />
              </Line>
            </button>
          </m.form>
        </m.div>
        <div className="ac-fscroll">
          {personal && (
            <Sentences as="p" id={hintId} className="ac-hint" role="note">
              전화번호·이메일은 가려서 보내요.
            </Sentences>
          )}
          {sp.error && (
            <p className="ac-hint" role="status">
              {sp.error}
            </p>
          )}
          <m.p className="ac-lbl" variants={mo.label}>이렇게 물어보세요</m.p>
          <ul className="ac-exl">
            {HOME_EXAMPLES.map((t, i) => (
              <m.li key={t} variants={mo.ex} custom={i}>
                <m.button
                  type="button"
                  className="ac-row"
                  disabled={busy}
                  layoutId={mo.fly ? flyId(t) : undefined}
                  style={ROW_R}
                  whileTap={{ scale: TAP }}
                  transition={fly ?? SPRING.press}
                  onClick={() => onPick(i)}
                >
                  <span>{t}</span>
                  <Line d="M9 5l7 7-7 7" size={18} />
                </m.button>
              </m.li>
            ))}
          </ul>
        </div>
        {SHOW_NOTES && <m.p className="ac-fnote" variants={mo.label}>질문은 저장되지 않고, 닫으면 사라져요.</m.p>}
      </m.div>
    </m.div>
  )
}
