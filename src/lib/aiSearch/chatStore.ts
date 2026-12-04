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
import { fetchLead, contextOf, leadInput, shouldLead, LEAD_TIMEOUT_MS } from './lead'
import type { LeadHistory, LeadInput } from './lead'
import { appTurn, applyEvent, classifyFailure, failTurn, historyOf, isPlaceData, newTurn, placeAskOf, shouldUseEngine } from './chat'
import { hasPlaceCue } from './knowledge'
import type { AskOutcome, ChatState, FlowTurn, Turn } from './chatTypes'
import { loadFlows } from './flowsData'
import { engineQuestion, findFlow, startTurn, stepTo } from './flows'
import type { FlowSet } from './flows'

// 대화 저장소. 기록은 메모리에만 둔다(새로고침하면 사라진다).
export type ChatDeps = {
  understand: (text: string, context?: string) => Promise<Understood> // context: 앞 차례 한 줄 요약(대화 안에서만)
  answerAsk: (question: string, slots: { topic?: string; query?: string }, force: boolean) => Promise<AskAnswer | null>
  streamAnswer: typeof streamDefault
  answerUrl: string
  flows?: () => Promise<FlowSet | null> // 미리 만든 질문 흐름. 없으면(시험 등) 흐름을 쓰지 않는다
  now?: () => number
  aiOn?: () => boolean // 꺼져 있으면 질문 흐름도 열지 않고 키워드 검색만(없으면 켜진 것으로 본다)
  lead?: (o: { question: string; history: LeadHistory; input: LeadInput; signal: AbortSignal }) => Promise<string | null> // 카드 앞 AI 한마디(없으면 카드만)
  leadMs?: number // 한마디를 기다리는 최대 시간(기본 4초)
}

const defaultDeps: ChatDeps = {
  // 홈의 분류 호출과 똑같이 부른다
  understand: (text, context) => understandDefault(text, { url: AI_INTENT_URL, enabled: getAiEnabled(), token: getSession()?.token, context }),
  lead: (o) => fetchLead({ url: AI_ANSWER_URL, ...o }),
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

  // 한마디를 최대 ms만 기다린다. 늦거나 실패하거나 끊기면 null(던지지 않는다).
  async function waitLead(fn: NonNullable<ChatDeps['lead']>, o: { question: string; history: LeadHistory; input: LeadInput }, outer: AbortSignal, ms: number): Promise<string | null> {
    const c = new AbortController()
    const onOuter = () => c.abort()
    if (outer.aborted) return null
    outer.addEventListener('abort', onOuter, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        fn({ ...o, signal: c.signal }).catch(() => null),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            c.abort()
            resolve(null)
          }, ms)
        }),
      ])
    } catch {
      return null
    } finally {
      if (timer) clearTimeout(timer)
      outer.removeEventListener('abort', onOuter)
    }
  }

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
    const context = from === 'chat' ? contextOf(get().turns) || undefined : undefined // 앞 차례 한 줄(홈에서는 없음)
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
        r = await (context ? deps.understand(text, context) : deps.understand(text))
        if (stale()) return { kind: 'none' }
        const safeAsk = async (slots: { topic?: string; query?: string }, force: boolean): Promise<AskAnswer | null> => {
          try {
            return await deps.answerAsk((r as Understood).question, slots, force)
          } catch {
            return null
          }
        }
        // 장소 찾기 질문(화장실·편의시설·정류장·상품권)에 장소·「근처」가 있으면 질문 흐름보다 먼저 앱 자료를 찾는다:
        // 실제 장소를 찾으면 흐름의 되묻기(「무엇을 찾으세요?」) 대신 그 자료 카드로 답한다(「북구청 근처 저상버스 정류장」).
        const place = from === 'chat' && r.reason !== 'blocked' ? placeAskOf(r) : null
        const pre = place && hasPlaceCue(r.question) ? { a: await safeAsk(place, true) } : null
        if (stale()) return { kind: 'none' }
        const skipFlow = !!pre && isPlaceData(pre.a) && !shouldUseEngine(r, pre.a)
        if (!skipFlow && r.reason !== 'blocked' && (await tryFlow(r.slots.topic))) return { kind: 'chat' }
        if (stale()) return { kind: 'none' }
        if (r.intent === 'ask' || (r.intent === 'unknown' && r.reason !== 'blocked')) {
          ans = pre ? pre.a : await safeAsk(r.slots, r.intent === 'ask')
        } else if (place) {
          // 화장실 찾기·정류장 찾기는 화면 바로 가기 대신 앱 자료(가까운 곳·개방 시간)로 답한다. 자료가 없으면 이동 카드 그대로.
          const found = pre ? pre.a : await safeAsk(place, true)
          if (isPlaceData(found)) ans = found
        }
        if (stale()) return { kind: 'none' }
        if (!shouldUseEngine(r, ans)) {
          if (from === 'home') return { kind: 'app', result: { r, ans } }
          const failed = classifyFailure(r, ans)
          if (failed) {
            patch(id, (t) => failTurn(t, failed))
            return { kind: 'chat' }
          }
          const app = { r, ans }
          // 카드 앞 AI 한마디: 기다리는 동안은 회색 대기 모양 그대로, 4초 안에 안 오면 조용히 카드만
          const input = deps.lead && (deps.aiOn?.() ?? true) && shouldLead(clean) ? leadInput(app) : null
          let text: string | null = null
          if (input && deps.lead) text = await waitLead(deps.lead, { question: clean, history: historyOf(get().turns), input }, mineCtl.signal, deps.leadMs ?? LEAD_TIMEOUT_MS)
          if (stale()) return { kind: 'none' }
          patch(id, () => ({ ...appTurn(id, shown, app, clean), ...(text ? { lead: { text, at: (deps.now ?? Date.now)() } } : {}) }))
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
            rr = await (context ? deps.understand(text, context) : deps.understand(text))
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
        const failed = done ? classifyFailure(done, ans) : 'error'
        if (done && !failed) patch(id, () => appTurn(id, shown, { r: done, ans }, clean))
        else patch(id, (t) => failTurn(t, failed ?? 'error'))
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
