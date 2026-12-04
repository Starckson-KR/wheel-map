import { TO } from '../nav'
import { buildHash } from './intents'
import { needsOutsideApp } from './outsideApp'
import { isGenericPlace } from './handoff'
import type { Understood } from './client'
import type { AskAnswer, Topic } from './knowledge'
import { turnSummary } from './lead'
import type { ActionTarget, AnswerAction, AnswerEvent, AnswerFail, AppResult, Step, Turn } from './chatTypes'

// 대화 상태를 다루는 순수 함수들(React·fetch 없음).

// 앱 자료가 더 잘 아는 장소 찾기 주제: 분류가 이 주제를 골랐고 앱 자료가 그 주제에서 답을 찾았으면 엔진에 보내지 않는다
export const PLACE_TOPICS: readonly Topic[] = ['toilet', 'facility', 'voucher', 'bus']

// 엔진으로 보낼지. AI가 꺼졌거나 분류가 실패해 키워드로 넘어간 경우(source가 keyword)는 보내지 않는다.
// 주제는 분류(모델)가 고른 것만 믿는다: 낱말로 짐작한 주제는 「병원 갈 때 차를 부를 수 있나요」를 병원 목록으로 보낸다.
export function shouldUseEngine(r: Understood, ans: AskAnswer | null): boolean {
  if (r.source !== 'ai') return false
  if (r.intent !== 'ask' && r.intent !== 'unknown') return false
  const topic = r.slots.topic
  if (!(ans?.found && ans.topic === topic && (PLACE_TOPICS as readonly string[]).includes(topic ?? ''))) return true
  // 앱 자료가 답하지 못하는 조건(24시간·야간·응급 등)이 있으면 장소 주제여도 엔진으로. 화장실은 개방시간 거르기가 있어 앱 자료로 둔다.
  return topic !== 'toilet' && needsOutsideApp(r.question)
}

// 대화 화면에서 이동(화면 바로 가기)으로 분류된 장소 찾기 질문을 앱 자료 카드로 답할지: 화장실 찾기(toilet_find)는 화장실 자료,
// 저상버스(bus)는 정류장을 찾는 말일 때만 정류장 자료. 가는 길·도착 시간·앞 대화의 장소(「거기까지 버스로는?」)처럼 이동이 목적이면 이동 카드 그대로(null).
const BUS_TRAVEL_RE = /가는|가려|갈래|갈려|갈수|가요|가나요|가면|까지|타고|도착|언제|몇\s*분|몇\s*번|노선|시간|거기|그곳|그리로/
export function placeTopicOf(r: Understood): Topic | null {
  if (r.source !== 'ai') return null
  if (r.intent === 'toilet_find') return 'toilet'
  if (r.intent !== 'bus') return null
  if (BUS_TRAVEL_RE.test(r.question)) return null
  const place = r.slots.place
  if (place && !r.question.replace(/\s+/g, '').includes(place.replace(/\s+/g, ''))) return null // 앞 대화에서 이어받은 장소
  return 'bus'
}
// 앱 자료로 장소를 찾을 질문이면 찾을 주제·검색어(분류가 장소 주제로 ask를 골랐거나, 위의 이동 의도). 아니면 null.
export function placeAskOf(r: Understood): { topic?: string; query?: string } | null {
  if (r.source !== 'ai') return null
  if (r.intent === 'ask') return (PLACE_TOPICS as readonly string[]).includes(r.slots.topic ?? '') ? { topic: r.slots.topic, query: r.slots.query } : null
  const topic = placeTopicOf(r)
  return topic ? { topic } : null
}

// 앱 자료가 실제 장소를 찾았는가(고정 안내 카드 「저상버스 도착 정보」는 자료가 아니다)
export const isPlaceData = (ans: AskAnswer | null): ans is AskAnswer =>
  !!ans?.found && !!ans.topic && (PLACE_TOPICS as readonly string[]).includes(ans.topic) && ans.cards.length > 0 && ans.cards.every((c) => c.source !== '앱 안내')

// 분류가 망 끊김·시간 초과·오류·한도로 실패해 키워드로 넘어갔는데 앱 자료도 못 찾았으면, 「잘 모르겠어요」(질문이 잘못된 줄 안다) 대신
// 그 까닭의 실패 안내와 「다시 묻기」를 보인다. 다시 묻기는 분류를 건너뛰고 엔진으로 묻는다(retryLast). 키워드로 옮겨 갈 화면을 찾았으면 그대로 둔다.
const CLASSIFY_FAILS: readonly string[] = ['offline', 'timeout', 'limit', 'error']
export function classifyFailure(r: Understood, ans: AskAnswer | null): AnswerFail | null {
  if (r.source !== 'keyword' || !r.reason || !CLASSIFY_FAILS.includes(r.reason)) return null
  if (ans?.found) return null
  if (r.intent !== 'ask' && r.intent !== 'unknown') return null
  return r.reason as AnswerFail
}

// 홈 검색창을 누르거나 글을 칠 때 대화 화면을 열지. AI 검색이 꺼졌거나 답변 엔진이 꺼져 있다고 확인됐으면 열지 않고 홈에서 키워드 카드로 처리한다.
// 엔진 상태를 아직 모르면(확인 전·네트워크 불안) 연다: 대화 화면은 엔진이 꺼져 있어도 앱 자료 답으로 조용히 돌아간다.
export const shouldOpenHomeChat = (p: { aiOn: boolean; engine: 'unknown' | 'on' | 'off' }): boolean => p.aiOn && p.engine !== 'off'

// 대화 화면이 열릴 때 포커스를 어디에 줄지. 휴대폰(손가락 터치)에서 그냥 눌러 열었으면 자판을 올리지 않고 제목에 둔다
// (자판이 예시 질문을 가린다는 12/2 사용자 지적). 홈에서 글을 치다가 열렸거나 마우스·키보드 기기면 입력칸으로.
export const chatFocusTarget = (p: { typing: boolean; coarse: boolean }): 'input' | 'title' => (p.typing || !p.coarse ? 'input' : 'title')

// sent: 말풍선(q)과 엔진에 보낸 말이 다를 때만(흐름이 엔진으로 넘긴 질문). 다시 묻기가 같은 말을 보낸다.
export const newTurn = (id: number, q: string, sent?: string): Turn => ({ id, q, phase: 'working', steps: [], text: '', ...(sent && sent !== q ? { sent } : {}) })

const pending = (steps: Step[]) => steps.some((s) => !s.done)
const settled = (steps: Step[]) => steps.filter((s) => s.done)

export function applyEvent(turn: Turn, e: AnswerEvent): Turn {
  switch (e.type) {
    case 'need':
      return turn.steps.length ? turn : { ...turn, steps: [{ text: e.text, done: true }] }
    case 'status':
      if (e.phase === 'searching') return pending(turn.steps) ? turn : { ...turn, steps: [...turn.steps, { text: '공공 사이트 보는 중', done: false }] }
      {
        const steps = settled(turn.steps)
        for (const s of e.sites) {
          const text = `${s.name} 읽음`
          if (!steps.some((x) => x.text === text)) steps.push({ text, done: true })
        }
        return { ...turn, steps }
      }
    case 'delta':
      return { ...turn, text: turn.text + e.text, steps: settled(turn.steps) }
    case 'reset':
      return { ...turn, text: '' }
    case 'done': {
      const { type: _t, ...final } = e
      return { ...turn, phase: 'done', final, text: final.kind === 'answer' ? final.answer : '', steps: [] }
    }
    default:
      return turn
  }
}

export const failTurn = (turn: Turn, reason: AnswerFail): Turn => ({ ...turn, phase: 'failed', fail: reason, steps: [], text: '' })

export const appTurn = (id: number, q: string, result: AppResult, sent?: string): Turn => ({ ...newTurn(id, q, sent), phase: 'done', app: result })

// 끝난 턴 가운데 말할 거리가 있는 것만, 최근 2개: 엔진 답·되묻기, 앱 카드 턴(요약), 질문 흐름 턴(요약)
export function historyOf(turns: Turn[]): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = []
  for (const t of turns) {
    if (t.phase !== 'done') continue
    const q = t.sent ?? t.q
    if (t.final) {
      if (t.final.kind === 'answer' && t.final.answer) out.push({ q, a: t.final.answer })
      else if (t.final.kind === 'clarify' && t.final.clarify) out.push({ q, a: t.final.clarify.question })
    } else {
      const a = turnSummary(t)
      if (a) out.push({ q, a })
    }
  }
  return out.slice(-2)
}

// 종류 이름(병원·약국…) 걸러냄은 저상버스 주소(intents.ts)도 같이 써서 handoff.ts로 옮겼다(intents ↔ chat 순환 가져오기를 피함)
export { GENERIC_PLACES, isGenericPlace } from './handoff'
export const shownActions = (actions: AnswerAction[]): AnswerAction[] => actions.filter((a) => !(a.id === 'route' && isGenericPlace(a.to)))

// 지도 시트의 자리 나누기: 전화가 아닌 앞 두 개는 두 칸 타일, 전화는 줄, 나머지는 그 아래 줄
export function sheetLayout(all: AnswerAction[]): { tiles: AnswerAction[]; calls: AnswerAction[]; rest: AnswerAction[] } {
  const shown = shownActions(all)
  const others = shown.filter((a) => a.id !== 'call')
  return { tiles: others.slice(0, 2), calls: shown.filter((a) => a.id === 'call'), rest: others.slice(2) }
}

// 버튼 글자·아이콘·이동은 앱이 정한다(서버가 준 글은 쓰지 않는다)
export function actionTarget(a: AnswerAction): ActionTarget {
  switch (a.id) {
    case 'call':
      return { key: `call-${a.phone}`, label: a.name ? `${a.name} 전화하기` : `${a.phone} 전화하기`, icon: 'phone', href: `tel:${a.phone.replace(/[^\d-]/g, '')}`, primary: true }
    case 'route':
      return { key: 'route', label: '길찾기 열기', icon: 'route', hash: (a.to ? buildHash('route', { to: a.to }) : null) ?? TO.route }
    case 'map':
      return { key: `map-${a.layer}`, label: a.label, icon: a.icon, hash: `#/map?layer=${a.layer}` }
    case 'bus':
      return { key: 'bus', label: '저상버스 도착', icon: 'bus', hash: TO.bus }
    case 'facilities':
      return { key: 'facilities', label: '편의시설 지도 보기', icon: 'layers', hash: '#/map?layer=facility' }
    case 'report_new':
      return { key: 'report_new', label: '제보하기', icon: 'flag', hash: TO.newReport }
    case 'my_reports':
      return { key: 'my_reports', label: '내 제보', icon: 'list', hash: '#/report?section=mine' }
    case 'agency':
      return { key: 'agency', label: '담당 기관 안내', icon: 'office', hash: TO.agency }
    case 'benefits':
      return { key: 'benefits', label: '혜택·행사 보기', icon: 'gift', hash: TO.benefits }
  }
}

// 첫 문장과 나머지(합치면 원문). 마침표 뒤에 공백이 와야 문장 끝으로 보므로 1.5·06~23시에서 잘리지 않고,
// 「1. 항목」 같은 번호 매기기도 건너뛴다. 끝이 아직 안 왔으면 [text, ''].
export function splitLead(text: string): [string, string] {
  const re = /[.!?](?=\s)/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === '.' && /(^|\s)\d{1,2}$/.test(text.slice(0, m.index))) continue
    let end = m.index + 1
    while (end < text.length && /\s/.test(text[end])) end++
    if (end >= text.length) return [text, '']
    return [text.slice(0, end), text.slice(end)]
  }
  return [text, '']
}

export const FAIL_TEXT: Record<AnswerFail, { title: string; sub?: string }> = {
  timeout: { title: '답이 늦어지고 있어요.', sub: '잠시 뒤에 다시 물어봐 주세요.' },
  offline: { title: '인터넷이 끊겼어요.', sub: '연결을 확인하고 다시 물어봐 주세요.' },
  limit: { title: '지금은 질문이 많아 답하기 어려워요.', sub: '잠시 뒤에 다시 물어봐 주세요.' },
  busy: { title: '지금은 답하기 어려워요.', sub: '잠시 뒤에 다시 물어봐 주세요.' },
  error: { title: '답을 가져오지 못했어요.' },
}
