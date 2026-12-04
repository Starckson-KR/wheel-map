import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import Icon from './Icon'
import { AI_PREF_EVENT, getAiEnabled } from '../lib/aiSearch/aiPref'
import type { FallbackReason } from '../lib/aiSearch/client'
import { ask, closeChat, openChat, useChat } from '../lib/aiSearch/chatStore'
import { ensureEngineProbe, homeChatShown, sheetActions, useMapSheet } from '../lib/aiSearch/mapSheet'
import { shouldOpenHomeChat } from '../lib/aiSearch/chat'
import { AI_ANSWER_URL } from '../lib/config'
import type { AppResult } from '../lib/aiSearch/chatTypes'
import { MAX_QUESTION_CHARS, cleanQuestion, hasPersonalInfo } from '../lib/aiSearch/validate'
import { Sentences } from './Sentences'
import AppResultView from './aiChat/AppResultView'
import ChatScreen from './aiChat/ChatScreen'
import QuickCards from './aiChat/QuickCards'

// 홈 검색창: 질문을 쓰면 알맞은 화면을 「안내」한다. 자동으로 이동하지 않고, 사용자가 버튼을 눌러야 이동한다.
// 앱 기능으로 풀리는 질문은 아래 결과 카드로, 공공 사이트에서 찾아야 하는 질문은 대화 화면(ChatScreen)으로 간다.
const REASON_TEXT: Record<FallbackReason, string> = {
  off: '키워드로 찾았어요 (AI 검색이 꺼져 있어요)',
  offline: '인터넷이 끊겨 키워드로 찾았어요',
  timeout: 'AI 연결이 늦어 키워드로 찾았어요',
  limit: '지금은 AI 검색을 쓸 수 없어 키워드로 찾았어요',
  error: 'AI 연결이 안 돼 키워드로 찾았어요',
  blocked: '',
}

type State = { kind: 'idle' } | { kind: 'loading' } | ({ kind: 'done' } & AppResult)

// home은 부르는 쪽(HomePage)과의 약속으로만 남긴다. 지금은 홈 모양 하나뿐이다.
export default function AiSearch({ onHelp }: { onHelp: () => void; home?: boolean }) {
  const [q, setQ] = useState('')
  const [st, setSt] = useState<State>({ kind: 'idle' })
  const [aiOn, setAiOn] = useState(getAiEnabled)
  const anyChat = useChat((s) => s.open)
  const onMap = useMapSheet((s) => s.onMap)
  const engine = useMapSheet((s) => s.engine)
  const [seed, setSeed] = useState('')
  const chatOpen = homeChatShown({ chatOpen: anyChat, onMap })
  const turnCount = useChat((s) => s.turns.length)
  const seq = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  // 대화 화면이 펼쳐지고 줄어드는 자리(검색창). 열 때와 닫을 때 ChatScreen이 잰다.
  const form = useRef<HTMLFormElement>(null)
  const origin = useRef(() => form.current?.getBoundingClientRect() ?? null).current
  const inputId = useId()
  const hintId = useId()
  const busy = st.kind === 'loading'
  const personal = hasPersonalInfo(q)

  useEffect(() => {
    const on = () => setAiOn(getAiEnabled())
    window.addEventListener(AI_PREF_EVENT, on)
    return () => window.removeEventListener(AI_PREF_EVENT, on)
  }, [])

  // 엔진이 켜져 있는지 미리 알아 둔다(홈 검색창을 눌렀을 때 대화 화면을 열지 정하는 데 쓴다)
  useEffect(() => {
    void ensureEngineProbe(AI_ANSWER_URL)
  }, [])

  // 처음 치던 글(seed)은 첫 화면에만 쓴다: 대화가 시작됐거나 닫히면 비워서 「새 대화」 뒤 첫 화면에 다시 채워지지 않게 한다
  useEffect(() => {
    if (turnCount > 0 || !chatOpen) setSeed('')
  }, [turnCount, chatOpen])

  // 대화 화면이 닫히면 포커스를 검색 입력으로 돌려준다(뒤 화면 막기는 ChatScreen이 먼저 푼다)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !chatOpen) input.current?.focus({ preventScroll: true })
    wasOpen.current = chatOpen
  }, [chatOpen])

  // 사용자 동작(누르기·글 치기)으로만 연다. 포커스만으로는 열지 않아서, 대화를 닫고 포커스가 돌아와도 다시 열리지 않는다.
  const openFromHome = (text: string): boolean => {
    if (busy || !shouldOpenHomeChat({ aiOn, engine })) return false
    if (useMapSheet.getState().onMap) {
      closeChat() // 지도에 남은 대화에 이어 붙이지 않고 새로 연다
      sheetActions.reset()
    }
    setSeed(text)
    setQ('')
    openChat()
    return true
  }

  const run = async (text: string) => {
    if (busy) return
    const clean = cleanQuestion(text)
    if (!clean) return
    if (clean !== text.trim()) setQ(clean) // 가려진 글을 그대로 보여 준다
    if (useMapSheet.getState().onMap) {
      closeChat() // 지도에 남은 대화에 이어 붙이지 않고 새로 묻는다
      sheetActions.reset()
    }
    const id = ++seq.current
    setSt({ kind: 'loading' })
    let out: Awaited<ReturnType<typeof ask>>
    try {
      out = await ask(text, { from: 'home' })
    } catch {
      out = { kind: 'none' }
    }
    if (id !== seq.current) return
    if (out.kind === 'app') {
      setSt({ kind: 'done', ...out.result })
      return
    }
    setSt({ kind: 'idle' })
    if (out.kind === 'chat') setQ('') // 대화 화면이 맡았으니 홈 입력은 비운다
  }

  const r = st.kind === 'done' ? st.r : null
  const reason = r?.reason ? REASON_TEXT[r.reason] : ''

  return (
    <section className="hp-ai" aria-label="AI 검색">
      <form
        ref={form}
        role="search"
        className="hp-ask hp-ask-big"
        onSubmit={(e) => {
          e.preventDefault()
          void run(q)
        }}
      >
        <span className="hp-ask-ic" aria-hidden="true">
          <Icon name="search" size={22} />
        </span>
        <input
          ref={input}
          id={inputId}
          type="text"
          className="hp-ask-in"
          value={q}
          maxLength={MAX_QUESTION_CHARS}
          enterKeyHint="search"
          autoComplete="off"
          aria-label="질문 입력"
          aria-describedby={personal ? hintId : undefined}
          placeholder="무엇이 필요하세요?"
          onClick={() => void openFromHome(q)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !q.trim() && !e.nativeEvent.isComposing && openFromHome('')) e.preventDefault()
          }}
          onChange={(e) => {
            // 남은 글을 지워 빈칸이 될 때는 열지 않는다(글을 칠 때만 연다)
            const v = e.target.value
            if (!v.trim() || !openFromHome(v)) setQ(v)
          }}
        />
        {/* 글자를 쳐야 보내기 버튼이 나타난다 */}
        {q.trim() !== '' && (
          <button type="submit" className="hp-ask-btn hp-ask-go" aria-label="보내기" disabled={busy}>
            <Icon name="arrowUp" size={22} />
          </button>
        )}
      </form>
      {personal && (
        <Sentences as="p" id={hintId} className="hp-ai-hint" role="note">
          전화번호·이메일은 가려서 보내요.
        </Sentences>
      )}

      <div className="hp-ai-live" aria-live="polite" aria-atomic="true" aria-busy={busy}>
        {st.kind === 'loading' && (
          <div className="hp-ai-card" role="status">
            <span className="sr-only">질문을 이해하는 중이에요</span>
            <div className="sk-card" aria-hidden="true">
              <span className="sk-bar sk-w40" />
              <span className="sk-bar sk-w70" />
              <span className="sk-bar" />
            </div>
          </div>
        )}
        {st.kind === 'done' && (
          <div className="hp-ai-card">
            {/* 119·112 같은 급한 말이면 분류·엔진과 상관없이 맨 위에 빨간 카드(대화 화면과 같은 판별) */}
            <QuickCards question={st.r.question} />
            {/* 키워드로 넘어간 까닭은 홈 카드에서만 알린다 */}
            {reason && (
              <p className="hp-ai-meta">
                <span>{reason}</span>
              </p>
            )}
            <AppResultView result={st} onHelp={onHelp} />
          </div>
        )}
        {st.kind === 'idle' && !aiOn && <Sentences as="p" className="hp-ai-off">AI 검색이 꺼져 있어요. 키워드로만 찾아요.</Sentences>}
      </div>

      {/* 닫을 때 검색창 자리로 줄어드는 동안 화면을 남겨 둔다 */}
      <AnimatePresence>{chatOpen && <ChatScreen key="chat" onHelp={onHelp} seed={seed} origin={origin} />}</AnimatePresence>
    </section>
  )
}
