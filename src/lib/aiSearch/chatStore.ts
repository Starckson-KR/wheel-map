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
import type { AskOutcome, ChatState, FlowTurn, Turn } from './chatTypes'
import { loadFlows } from './flowsData'
import { engineQuestion, findFlow, startTurn, stepTo } from './flows'
import type { FlowSet } from './flows'

// 대화 저장소. 기록은 메모리에만 둔다(새로고침하면 사라진다).
export type ChatDeps = {
  understand: (text: string) => Promise<Understood>
  answerAsk: (question: string, slots: { topic?: string; query?: string }, force: boolean) => Promise<AskAnswer | null>
  streamAnswer: typeof streamDefault
  answerUrl: string
  flows?: () => Promise<FlowSet | null> // 미리 만든 질문 흐름. 없으면(시험 등) 흐름을 쓰지 않는다
  now?: () => number
  aiOn?: () => boolean // 꺼져 있으면 질문 흐름도 열지 않고 키워드 검색만(없으면 켜진 것으로 본다)
}

const defaultDeps: ChatDeps = {
  // 홈의 분류 호출과 똑같이 부른다
  understand: (text) => understandDefault(text, { url: AI_INTENT_URL, enabled: getAiEnabled(), token: getSession()?.token }),
  answerAsk: answerAskDefault,
  streamAnswer: streamDefault,
  answerUrl: AI_ANSWER_URL,
  flows: () => loadFlows().catch(() => null),
  aiOn: getAiEnabled,
  now: () => Date.now(),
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

  // noFlow: 질문 흐름을 건너뛰고 엔진으로 직행(「다른 걸 찾아요」·흐름이 엔진으로 보낸 질문)
  async function ask(text: string, opts: { from: 'home' | 'chat'; direct?: boolean; noFlow?: boolean; shown?: string }): Promise<AskOutcome> {
    const clean = cleanQuestion(text)
    if (!clean || get().busy) return { kind: 'none' }
    const { from, direct, noFlow } = opts
    const shown = opts.shown ? cleanQuestion(opts.shown) : clean // 말풍선에 보일 글(엔진에는 clean을 보낸다)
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
    if (from === 'chat' || direct) addTurn(newTurn(id, shown, clean)) // 내 질문이 곧바로 보이게

    try {
      let r: Understood | undefined
      let ans: AskAnswer | null = null
      // 질문이 미리 만든 흐름의 질문 꼴과 맞으면 그 흐름의 첫 칸(꼬리 질문)을 보인다. 분류 뒤·앱 자료 찾기 전(AI를 더 쓰지 않는다).
      const tryFlow = async (topic: string | undefined): Promise<boolean> => {
        if (noFlow || !deps.flows || !(deps.aiOn?.() ?? true)) return false
        const set = await deps.flows()
        if (!set || stale()) return false
        const hit = findFlow(set, clean, topic)
        if (!hit) return false
        const turn: Turn = { ...newTurn(id, clean), phase: 'done', flow: startTurn(hit, clean) }
        if (added) patch(id, () => turn)
        else addTurn(turn)
        return true
      }
      if (!direct) {
        r = await deps.understand(text)
        if (stale()) return { kind: 'none' }
        if (r.reason !== 'blocked' && (await tryFlow(r.slots.topic))) return { kind: 'chat' }
        if (stale()) return { kind: 'none' }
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
          patch(id, () => appTurn(id, shown, { r: r!, ans }, clean))
          return { kind: 'chat' }
        }
      }

      if (direct && (await tryFlow(undefined))) return { kind: 'chat' }
      if (stale()) return { kind: 'none' }

      const out = await deps.streamAnswer({
        url: deps.answerUrl,
        question: clean,
        history,
        signal: mineCtl.signal,
        onOpen: () => {
          if (stale() || added) return
          addTurn(newTurn(id, shown, clean)) // 엔진이 열린 뒤에야 대화 화면을 연다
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
        if (done) patch(id, () => appTurn(id, shown, { r: done, ans }, clean))
        else patch(id, (t) => failTurn(t, 'error'))
        return { kind: 'chat' }
      }
      if (out.status === 'fail') {
        if (added) patch(id, (t) => failTurn(t, out.reason))
        else addTurn(failTurn(newTurn(id, shown, clean), out.reason))
      }
      return { kind: 'chat' }
    } finally {
      if (!stale()) set({ busy: false })
      if (ctl === mineCtl) ctl = null
    }
  }

  // 흐름의 선택지·칩을 눌렀을 때: AI 없이 같은 묶음 안의 다음 칸으로 간다(새 턴). 엔진 칸·만료 칸이면 그 질문을 엔진으로 보낸다.
  let picking = false // 흐름 파일을 기다리는 동안 칩을 또 눌러도 같은 칸이 두 번 쌓이지 않게
  const pickFlow = async (from: FlowTurn, next: string, label: string): Promise<AskOutcome> => {
    if (get().busy || picking) return { kind: 'none' }
    picking = true
    try {
      return await pickFlowOnce(from, next, label)
    } finally {
      picking = false
    }
  }
  const pickFlowOnce = async (from: FlowTurn, next: string, label: string): Promise<AskOutcome> => {
    const mine = epoch
    const fs = deps.flows ? await deps.flows() : null
    if (mine !== epoch || get().busy) return { kind: 'none' } // 기다리는 동안 새 대화·닫기·다른 질문이 있었으면 이 선택은 버린다
    const step = fs ? stepTo(fs, from, next, (deps.now ?? Date.now)()) : { kind: 'engine' as const }
    if (step.kind === 'engine') return ask(engineQuestion(from.root, label), { from: 'chat', direct: true, noFlow: true, shown: label })
    const id = ++turnSeq
    set0(id, label, step.flow)
    return { kind: 'chat' }
  }
  const set0 = (id: number, q: string, flow: FlowTurn) =>
    set((s) => ({ open: true, turns: [...s.turns, { ...newTurn(id, q), phase: 'done', flow }] }))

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
    return ask(last.sent ?? last.q, { from: 'chat', direct: true, shown: last.q, noFlow: !!last.sent })
  }

  return { useChat, ask, openChat, newChat, closeChat, retryLast, pickFlow }
}

const chat = createChat()
export const useChat = chat.useChat
export const ask = chat.ask
export const openChat = chat.openChat
export const newChat = chat.newChat
export const closeChat = chat.closeChat
export const retryLast = chat.retryLast
export const pickFlow = chat.pickFlow
