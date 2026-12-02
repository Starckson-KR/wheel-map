import { create } from 'zustand'
import { AI_ANSWER_URL, AI_INTENT_URL } from '../config'
import { getSession } from '../account/api'
import { getAiEnabled } from './aiPref'
import { understand as understandDefault } from './client'
import type { Understood } from './client'
import { answerAsk as answerAskDefault } from './knowledgeData'
import type { AskAnswer } from './knowledge'
import { cleanQuestion } from './validate'
import { streamAnswer as streamDefault } from './answerClient'
import { appTurn, applyEvent, failTurn, historyOf, newTurn, shouldUseEngine } from './chat'
import type { AskOutcome, ChatState, Turn } from './chatTypes'

// 대화 저장소. 기록은 메모리에만 둔다(새로고침하면 사라진다).
export type ChatDeps = {
  understand: (text: string) => Promise<Understood>
  answerAsk: (question: string, slots: { topic?: string; query?: string }, force: boolean) => Promise<AskAnswer | null>
  streamAnswer: typeof streamDefault
  answerUrl: string
}

const defaultDeps: ChatDeps = {
  // 홈의 분류 호출과 똑같이 부른다
  understand: (text) => understandDefault(text, { url: AI_INTENT_URL, enabled: getAiEnabled(), token: getSession()?.token }),
  answerAsk: answerAskDefault,
  streamAnswer: streamDefault,
  answerUrl: AI_ANSWER_URL,
}

export function createChat(deps: ChatDeps = defaultDeps) {
  const useChat = create<ChatState>(() => ({ open: false, busy: false, turns: [] }))
  const { getState: get, setState: set } = useChat
  let epoch = 0 // newChat·closeChat이 올린다: 늦게 도착한 조각이 새 대화에 섞이지 않게 요청마다 비교
  let turnSeq = 0
  let ctl: AbortController | null = null

  const patch = (id: number, fn: (t: Turn) => Turn) =>
    set((s) => ({ turns: s.turns.map((t) => (t.id === id ? fn(t) : t)) }))

  function cut() {
    epoch++
    ctl?.abort()
    ctl = null
  }

  async function ask(text: string, opts: { from: 'home' | 'chat'; direct?: boolean }): Promise<AskOutcome> {
    const clean = cleanQuestion(text)
    if (!clean || get().busy) return { kind: 'none' }
    const { from, direct } = opts
    const mine = epoch
    const stale = () => mine !== epoch
    const id = ++turnSeq
    const history = historyOf(get().turns)
    const mineCtl = new AbortController()
    ctl = mineCtl
    let added = false
    const addTurn = (turn: Turn) => {
      added = true
      set((s) => ({ open: true, turns: [...s.turns, turn] }))
    }
    set({ busy: true })
    if (from === 'chat' || direct) addTurn(newTurn(id, clean)) // 내 질문이 곧바로 보이게

    try {
      let r: Understood | undefined
      let ans: AskAnswer | null = null
      if (!direct) {
        r = await deps.understand(text)
        if (r.intent === 'ask' || (r.intent === 'unknown' && r.reason !== 'blocked')) {
          try {
            ans = await deps.answerAsk(r.question, r.slots, r.intent === 'ask')
          } catch {
            ans = null
          }
        }
        if (stale()) return { kind: 'none' }
        if (!shouldUseEngine(r, ans)) {
          if (from === 'home') return { kind: 'app', result: { r, ans } }
          patch(id, () => appTurn(id, clean, { r: r!, ans }))
          return { kind: 'chat' }
        }
      }

      const out = await deps.streamAnswer({
        url: deps.answerUrl,
        question: clean,
        history,
        signal: mineCtl.signal,
        onOpen: () => {
          if (stale() || added) return
          addTurn(newTurn(id, clean)) // 엔진이 열린 뒤에야 대화 화면을 연다
        },
        onEvent: (e) => {
          if (!stale()) patch(id, (t) => applyEvent(t, e))
        },
      })
      if (stale()) return { kind: 'none' }

      if (out.status === 'off') {
        if (r && from === 'home') return { kind: 'app', result: { r, ans } }
        // 분류 없이 바로 물은 경로(칩·다시 묻기)는 여기서 한 번 분류해 앱 자료 답으로 넘어간다. 분류도 실패할 때만 실패 안내.
        let rr = r
        if (!rr) {
          try {
            rr = await deps.understand(text)
            if (rr.intent === 'ask' || (rr.intent === 'unknown' && rr.reason !== 'blocked')) {
              try {
                ans = await deps.answerAsk(rr.question, rr.slots, rr.intent === 'ask')
              } catch {
                ans = null
              }
            }
          } catch {
            rr = undefined
          }
          if (stale()) return { kind: 'none' }
        }
        const done = rr
        if (done) patch(id, () => appTurn(id, clean, { r: done, ans }))
        else patch(id, (t) => failTurn(t, 'error'))
        return { kind: 'chat' }
      }
      if (out.status === 'fail') {
        if (added) patch(id, (t) => failTurn(t, out.reason))
        else addTurn(failTurn(newTurn(id, clean), out.reason))
      }
      return { kind: 'chat' }
    } finally {
      if (!stale()) set({ busy: false })
      if (ctl === mineCtl) ctl = null
    }
  }

  // 빈 대화 화면(첫 화면)을 연다. 이미 열려 있으면 그대로 둔다.
  const openChat = () => {
    if (!get().open) set({ open: true })
  }
  const newChat = () => {
    cut()
    set({ busy: false, turns: [] })
  }
  const closeChat = () => {
    cut()
    set({ busy: false, open: false, turns: [] })
  }
  const retryLast = async (): Promise<AskOutcome> => {
    const last = get().turns[get().turns.length - 1]
    if (!last || last.phase !== 'failed' || get().busy) return { kind: 'none' }
    set((s) => ({ turns: s.turns.slice(0, -1) }))
    return ask(last.q, { from: 'chat', direct: true })
  }

  return { useChat, ask, openChat, newChat, closeChat, retryLast }
}

const chat = createChat()
export const useChat = chat.useChat
export const ask = chat.ask
export const openChat = chat.openChat
export const newChat = chat.newChat
export const closeChat = chat.closeChat
export const retryLast = chat.retryLast
