import type { Understood } from './client'
import type { AskAnswer } from './knowledge'

// AI 검색 대화의 공통 타입. 홈 대화 화면과 (다음 단계) 지도 시트가 같은 상태·조각을 쓴다.
// 화면(React)과 무관한 모양만 둔다.

// ---------- 답변 엔진(POST /answer) 응답: worker/src/answerCore.ts·answer.ts와 같은 모양 ----------
export type AnswerKind = 'answer' | 'clarify' | 'out_of_scope' | 'not_found'
export type AnswerSource = { name: string; domain: string; url: string; title: string }
export type AnswerAction =
  | { id: 'bus' | 'facilities' | 'report_new' | 'my_reports' | 'agency' | 'benefits' }
  | { id: 'route'; to?: string }
  | { id: 'call'; phone: string; name?: string } // name은 질문 흐름만 채운다(전화가 여러 개일 때 어느 곳인지)
  | { id: 'map'; layer: string; icon: string; label: string } // 질문 흐름 전용: 지도를 그 칩(layer)이 켜진 채로 연다. 답변 엔진은 보내지 않는다.
export type AnswerFinal = {
  kind: AnswerKind
  need: string
  answer: string // kind가 answer일 때만 채워진다
  sources: AnswerSource[]
  actions: AnswerAction[]
  followups: string[]
  clarify?: { question: string; options: string[] }
  notice: string
}
export type AnswerEvent =
  | { type: 'need'; text: string }
  | { type: 'status'; phase: 'searching'; query: string }
  | { type: 'status'; phase: 'reading'; sites: { name: string; domain: string }[] }
  | { type: 'delta'; text: string }
  | { type: 'reset' } // 지금까지 흘린 답 글자를 지운다
  | ({ type: 'done' } & AnswerFinal)
  | { type: 'error'; reason: 'timeout' | 'busy' | 'upstream' }

// ---------- 앱 쪽 ----------
// 답을 못 받은 까닭(화면 안내에 쓴다). limit=한도 초과(429), busy=서버가 바쁨, error=그 밖.
export type AnswerFail = 'timeout' | 'offline' | 'limit' | 'busy' | 'error'
// off = 엔진이 꺼져 있음(404·503 등) → 부른 쪽이 앱 안 답변으로 조용히 돌아간다.
export type StreamOutcome = { status: 'done'; final: AnswerFinal } | { status: 'off' } | { status: 'fail'; reason: AnswerFail }

// 앱 기능으로 답한 결과(지금의 홈 결과 카드와 같은 재료)
export type AppResult = { r: Understood; ans: AskAnswer | null }

// 찾는 중 줄: 읽은 필요, 「○○ 읽음」, 「공공 사이트 보는 중」
export type Step = { text: string; done: boolean }

// 미리 만든 질문 흐름(data/flows)의 한 칸. 화면에 필요한 값을 풀어서 담아 둔다(자료를 다시 찾지 않는다).
export type FlowChip = { label: string; next: string }
export type FlowView =
  | { kind: 'ask'; question: string; options: FlowChip[] } // 꼬리 질문과 선택지
  | { kind: 'node'; answer: string; sources: AnswerSource[]; actions: AnswerAction[]; chips: FlowChip[] } // 답·출처·바로 하기 버튼(앱 칸은 answer가 빈 글)
export type FlowTurn = { topic: string; flowId: string; root: string; emergency?: boolean; view: FlowView }

// 대화의 한 턴(내 질문 + 그에 대한 답)
export type Turn = {
  id: number
  q: string
  sent?: string // 엔진에 보낸 말(말풍선 q와 다를 때만)
  phase: 'working' | 'done' | 'failed'
  steps: Step[] // working 동안만 보인다
  text: string // 흘러나오는 답 글자(끝나면 final.answer)
  final?: AnswerFinal // 엔진이 답한 턴
  app?: AppResult // 앱 기능으로 답한 턴(대화 안에서 친 질문이 이동 의도 등일 때)
  flow?: FlowTurn // 미리 만든 질문 흐름으로 답한 턴(AI 호출 없음)
  lead?: { text: string; at: number } // 앱 카드 앞에 붙는 AI 한마디(at = 받은 시각 ms, 글자 흐름의 기준)
  fail?: AnswerFail // phase가 failed일 때
}

// 기록은 메모리에만 둔다(서버·기기에 저장하지 않는다).
export type ChatState = { open: boolean; busy: boolean; turns: Turn[] }

// 질문 한 번을 처리한 결과: app = 앱 기능 결과를 부른 쪽이 직접 보여 준다(홈 결과 카드), chat = 대화 화면이 맡았다, none = 아무 일도 없었다(빈 질문·이미 처리 중)
export type AskOutcome = { kind: 'app'; result: AppResult } | { kind: 'chat' } | { kind: 'none' }

// 바로 하기 버튼 하나. hash면 앱 안 이동(go), href면 링크(tel:)
export type ActionTarget = { key: string; label: string; icon: string; hash?: string; href?: string; primary?: boolean }
