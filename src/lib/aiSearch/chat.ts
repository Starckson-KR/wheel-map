import { TO } from '../nav'
import { buildHash } from './intents'
import { needsOutsideApp } from './outsideApp'
import type { Understood } from './client'
import type { AskAnswer, Topic } from './knowledge'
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

// 엔진이 답한 턴 가운데 본문이 있는 것만, 최근 2개
export function historyOf(turns: Turn[]): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = []
  for (const t of turns) {
    if (t.phase !== 'done' || !t.final) continue
    if (t.final.kind === 'answer' && t.final.answer) out.push({ q: t.sent ?? t.q, a: t.final.answer })
    else if (t.final.kind === 'clarify' && t.final.clarify) out.push({ q: t.sent ?? t.q, a: t.final.clarify.question })
  }
  return out.slice(-2)
}

// 목적지가 장소 이름이 아니라 종류 이름(병원·약국…)이면 길찾기 후보가 엉뚱한 곳(동물병원 등)으로 채워진다.
// 그런 길찾기 버튼은 만들지 않는다(장소를 지어내지 않는다). worker/src/answerCore.ts에도 같은 걸러냄이 있다.
export const GENERIC_PLACES: readonly string[] = ['병원', '종합병원', '큰병원', '의원', '약국', '학교', '은행', '마트', '시장', '관공서', '복지관', '편의점', '식당', '카페']
export const isGenericPlace = (to: string | undefined): boolean => !!to && GENERIC_PLACES.includes(to.replace(/\s+/g, ''))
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
