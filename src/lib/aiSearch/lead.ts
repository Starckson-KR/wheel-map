import { quickKinds } from './quickPath'
import { stripControl } from './validate'
import { busPlace, targetFor } from './intents'
import type { MovableIntent } from './intents'
import type { Topic } from './knowledge'
import { splitLead } from './chat'
import type { AppResult, Turn } from './chatTypes'

// 카드 앞 AI 한마디(POST {AI_ANSWER_URL}/lead)와 앞 대화 이어받기에 쓰는 순수 함수·fetch(React 없음).

// 지식 답 카드의 주제 이름(화면 AppResultView와 같은 말)
export const TOPIC_LABEL: Record<Topic, string> = {
  benefit: '혜택·행사',
  toilet: '장애인화장실',
  facility: '편의시설',
  voucher: '상품권 가맹점',
  bus: '버스 정류장',
  agency: '담당 기관',
  howto: '제보·이용 방법',
}

export type LeadCard = { title: string; body?: string; meta?: string }
export type LeadInput = { kind: string; total?: number; cards: LeadCard[] }
export type LeadHistory = { q: string; a: string }[]

const GO_KIND = '바로 가기'
const GO_INTENTS: readonly string[] = ['route', 'bus', 'toilet_find', 'report_new', 'my_reports', 'agency', 'receipt_lookup', 'progress', 'my_score', 'alerts']
const MAX_CARDS = 3
// 바로 가기 화면에서 할 수 있는 일(앱이 정한 고정 글, 화면에는 안 보임). 한마디가 짐작 대신 이 말로 화면을 설명한다.
// 장애인화장실 지도는 noteFor 안내가 같은 말을 하므로 뺀다.
const SCREEN_DO: Partial<Record<string, string>> = {
  route: '휠체어로 갈 수 있는 길과 길 위 장애요소를 보는 길찾기',
  bus: '저상버스로 가는 길과 타는 정류장에 오는 저상버스 도착 정보를 보는 길찾기',
  report_new: '사진과 위치로 불편한 곳을 제보하는 화면',
  my_reports: '내가 낸 제보와 처리 상황을 보는 화면',
  agency: '불편 유형별 담당 기관을 보는 화면',
  receipt_lookup: '접수번호로 제보 처리 상황을 찾는 화면',
  progress: '동네 불편이 얼마나 고쳐졌는지 보는 화면',
  my_score: '내 참여 점수를 보는 화면',
  alerts: '받은 알림을 보는 화면',
}
const LEAD_MIN = 2
const LEAD_MAX_CHARS = 140
const CONTEXT_MAX = 160
export const LEAD_TIMEOUT_MS = 4000

const clip = (s: string, n: number) => stripControl(s).slice(0, n)

// 카드 앞에 한마디를 붙일 수 있는 앱 결과인지. 붙일 수 없으면 null.
// 카드의 좌표(lat·lng)는 절대 넣지 않는다(위치를 서버로 보내지 않는다): 제목·답·meta 글만 옮긴다.
export function leadInput(app: AppResult): LeadInput | null {
  const { r, ans } = app
  if (r.source !== 'ai') return null
  if (ans) {
    if (!ans.found || ans.cards.length < 1) return null
    // 내 위치 기준 거리는 화면에 「약 240m」로만 보이므로, 한마디에는 「지금 위치에서」로 기준을 밝혀 보낸다(다른 곳 기준으로 읽지 않게)
    // 「북구청 근처 정류장」의 북구청 정류장 자신(거리 없음)은 질문한 곳 그 자리라고 밝힌다
    const meta = (m: string, title: string) =>
      ans.near === '내 위치' && /^약 [\d.]+(m|km)/.test(m) ? `지금 위치에서 ${m}` : ans.near && ans.near === `${title} 정류장` ? `기준 정류장 · ${m}` : m
    const cards: LeadCard[] = ans.cards.slice(0, MAX_CARDS).map((c) => {
      const o: LeadCard = { title: clip(c.title, 40) }
      if (c.answer) o.body = clip(c.answer, 120)
      if (c.meta) o.meta = clip(meta(c.meta, c.title), 60)
      return o
    })
    return { kind: clip(ans.topic ? TOPIC_LABEL[ans.topic] : '앱 자료', 20), total: ans.total, cards }
  }
  if (!GO_INTENTS.includes(r.intent)) return null
  const t = targetFor(r.intent as MovableIntent, r.question, r.slots)
  const route = r.slots.from || r.slots.to ? [r.slots.from && `출발 ${r.slots.from}`, r.slots.to && `도착 ${r.slots.to}`].filter(Boolean).join(' · ') : ''
  // 저상버스는 물은 장소를 도착지로 채워 연다(안내 글 「도착 ○○으로 저상버스 길찾기를 열어요」). 종류 이름(병원 등)처럼 채우지 못한 장소만
  // 알리되 화면에서 직접 넣는다고 밝힌다(「○○까지 경로를 보여 줘요」로 넘치지 않게)
  const place = r.intent === 'bus' && r.slots.place && !busPlace(r.slots) ? clip(r.slots.place, 20) : ''
  const body = t.note ?? (route || (place ? `찾는 곳 ${place}` : undefined))
  const card: LeadCard = { title: clip(t.label, 40) }
  if (body) card.body = clip(body, 120)
  const doing = t.label === '참여 랭킹' ? '참여 순위를 보는 화면' : SCREEN_DO[r.intent]
  if (doing) card.meta = clip(place ? `${doing} · 장소는 화면에서 직접 넣어요` : doing, 60)
  // 바로 가기는 개수를 보내지 않는다(1을 보내면 모델이 「1곳 찾았어요」로 읽는다)
  return { kind: GO_KIND, cards: [card] }
}

// 응급·위협 질문(빨간 119·112 카드가 나오는 질문)에는 한마디를 붙이지 않는다
export function shouldLead(question: string): boolean {
  const k = quickKinds(question)
  return !k.includes('emergency') && !k.includes('threat')
}

// 받은 글 확인(Worker가 이미 검증하지만 앱도 다시 본다)
function verifyLead(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const b = body as Record<string, unknown>
  if (b.ok !== true || typeof b.text !== 'string') return null
  const text = stripControl(b.text)
  return text.length >= LEAD_MIN && text.length <= LEAD_MAX_CHARS ? text : null
}

export type FetchLeadOptions = {
  url: string
  question: string
  history?: LeadHistory
  input: LeadInput
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

// 한마디 한 번 받기. 던지지 않고 다시 시도하지 않는다. 4초 안에 못 받으면 null(조용히 카드만).
export async function fetchLead(o: FetchLeadOptions): Promise<string | null> {
  const ctl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    if (o.signal?.aborted) return null
    const cards = o.input.cards.slice(0, MAX_CARDS).map((c) => ({ title: c.title, ...(c.body ? { body: c.body } : {}), ...(c.meta ? { meta: c.meta } : {}) }))
    const payload = {
      question: o.question,
      ...(o.history && o.history.length ? { history: o.history } : {}),
      kind: o.input.kind,
      total: o.input.total,
      cards,
    }
    const give = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        ctl.abort()
        resolve(null)
      }, o.timeoutMs ?? LEAD_TIMEOUT_MS)
      onAbort = () => {
        ctl.abort()
        resolve(null)
      }
      o.signal?.addEventListener('abort', onAbort, { once: true })
    })
    const work = (async () => {
      const res = await (o.fetchImpl ?? fetch)(`${o.url.replace(/\/+$/, '')}/lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctl.signal,
      })
      if (res.status !== 200) return null
      return verifyLead(await res.json().catch(() => null))
    })().catch(() => null)
    return await Promise.race([work, give])
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
    if (onAbort) o.signal?.removeEventListener('abort', onAbort)
  }
}

// 받은 시각(at)부터 흐른 시간으로 몇 글자까지 보일지(0~len). 다시 그려져도 이미 다 보인 글은 그대로 다 보인다.
export function typedCount(len: number, elapsedMs: number, msPerChar = 28): number {
  if (!(len > 0)) return 0
  if (!Number.isFinite(elapsedMs)) return elapsedMs > 0 ? len : 0
  if (elapsedMs <= 0 || !(msPerChar > 0)) return msPerChar > 0 ? 0 : len
  return Math.min(len, Math.floor(elapsedMs / msPerChar))
}

const SUMMARY_MAX = 70
const firstSentence = (s: string) => clip(splitLead(s.trim())[0], SUMMARY_MAX)

// 끝난 차례 하나의 한 줄 요약(앞 대화로 넘긴다). 요약할 게 없으면 ''.
export function turnSummary(t: Turn): string {
  if (t.phase !== 'done') return ''
  if (t.final) {
    if (t.final.kind === 'answer') return t.final.answer ? firstSentence(t.final.answer) : ''
    if (t.final.kind === 'clarify') return t.final.clarify ? clip(t.final.clarify.question, SUMMARY_MAX) : ''
    return ''
  }
  if (t.app) {
    if (t.lead?.text) return clip(t.lead.text, SUMMARY_MAX)
    const input = leadInput(t.app)
    if (!input) return ''
    if (input.kind === GO_KIND) {
      const c = input.cards[0]
      return clip(c.body ? `${c.title} · ${c.body}` : c.title, SUMMARY_MAX)
    }
    return clip(`${input.kind} ${input.cards.map((c) => c.title).join(', ')}`, SUMMARY_MAX)
  }
  if (t.flow) {
    const v = t.flow.view
    if (v.kind === 'ask') return clip(v.question, SUMMARY_MAX)
    return v.answer ? firstSentence(v.answer) : clip(t.q, SUMMARY_MAX)
  }
  return ''
}

// 분류에 넘길 앞 차례 한 줄(160자 이내). 마지막으로 끝난 차례를 보고, 실패한 차례는 건너뛴다. 없으면 ''.
export function contextOf(turns: Turn[]): string {
  let last: Turn | undefined
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].phase === 'done') {
      last = turns[i]
      break
    }
  }
  if (!last) return ''
  const a = turnSummary(last)
  if (!a) return ''
  const head = `앞 질문: ${clip(last.sent ?? last.q, 50)} / 앞 답: `
  return (head + a).slice(0, CONTEXT_MAX)
}
