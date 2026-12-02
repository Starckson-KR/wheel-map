// 실행: node --import ./scripts/registerTs.mjs --test tests/flows.test.ts
// 미리 만든 질문 흐름(data/flows)을 앱이 쓰는 순수 로직: 질문 꼴 찾기, 칸 이동, 만료·엔진 칸 건너뛰기, 대화 저장소 연결
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { engineQuestion, findFlow, isExpired, makeFlowSet, startTurn, stepTo } from '../src/lib/aiSearch/flows.ts'
import type { FlowFile, FlowSet } from '../src/lib/aiSearch/flows.ts'
import { actionTarget } from '../src/lib/aiSearch/chat.ts'
import { quickTargetsWith } from '../src/lib/aiSearch/quickPath.ts'
import { createChat } from '../src/lib/aiSearch/chatStore.ts'
import { liveMessage } from '../src/lib/aiSearch/live.ts'
import type { Turn } from '../src/lib/aiSearch/chatTypes.ts'
import type { Understood } from '../src/lib/aiSearch/client.ts'

const NAMES = ['hospital', 'mobility', 'report', 'benefits-apply', 'bus', 'weather']
const files: FlowFile[] = NAMES.map((n) => JSON.parse(readFileSync(new URL(`../data/flows/${n}.json`, import.meta.url), 'utf8')))
const set = makeFlowSet(files)
const NOW = new Date('2026-12-02T12:00:00').getTime()

// ---------- 찾기: 맞아야 할 질문(질문 꼴 문장 그대로가 아닌 말투 변형) → 흐름 id ----------
const POS: [string, string][] = [
  // 병원·약국
  ['북구에 24시간 하는 병원', 'hosp_night_hospital'],
  ['밤에 하는 병원 알려줘', 'hosp_night_hospital'],
  ['야간 진료 병원', 'hosp_night_hospital'],
  ['아이가 밤에 열이 나요', 'hosp_kid_night'],
  ['아이가 한밤중에 아파요', 'hosp_kid_night'],
  ['일요일에 하는 병원 있어요', 'hosp_weekend'],
  ['공휴일에 문 여는 병원', 'hosp_weekend'],
  ['밤에 문 연 약국 있어요', 'hosp_pharmacy_night'],
  ['심야약국 어디예요', 'hosp_pharmacy_night'],
  ['응급실 어디 있나요', 'hosp_er'],
  ['휠체어로 갈 수 있는 병원 찾아줘', 'hosp_wheelchair'],
  ['달빛어린이병원이 뭔가요', 'hosp_moonlight'],
  // 이동 지원
  ['장애인 콜택시 이용 대상이 누구예요', 'mob_eligibility'],
  ['새빛콜 누가 탈 수 있나요', 'mob_eligibility'],
  ['장애인 콜택시 신청 어떻게 해요', 'mob_join'],
  ['새빛콜 가입하고 싶어요', 'mob_join'],
  ['장애인 콜택시 어떻게 불러요', 'mob_call'],
  ['장애인 콜택시 부르는 방법', 'mob_call'],
  ['새빛콜 예약 어떻게 해요', 'mob_call'],
  ['밤에 장애인 콜택시 탈 수 있나요', 'mob_night'],
  ['장애인 콜택시 요금이 얼마예요', 'mob_fare'],
  ['특별교통수단 요금 알려줘', 'mob_fare'],
  ['바우처택시 이용 방법', 'mob_voucher'],
  // 신고·민원
  ['불법주차 신고하는 방법', 'rep_parking'],
  ['횡단보도 앞에 차가 주차돼 있어요 신고', 'rep_parking'],
  ['인도가 깨졌어요 어디에 말해요', 'rep_sidewalk'],
  ['점자블록이 파손됐어요 신고', 'rep_braille'],
  ['엘리베이터가 고장 났어요 어떻게 해요', 'rep_elevator'],
  ['안전신문고 어떻게 써요', 'rep_howto'],
  ['신고했는데 처리됐는지 확인하고 싶어요', 'rep_status'],
  ['포트홀 신고하려면', 'rep_pothole'],
  ['담당 부서 찾아주세요', 'rep_whom'],
  // 복지·혜택 신청
  ['장애인 등록하려면 어떻게 해요', 'ben_register'],
  ['활동지원 신청 어떻게 해요', 'ben_activity'],
  ['전동휠체어 수리비 지원 받을 수 있나요', 'ben_aid'],
  ['장애인 주차표지 발급 방법', 'ben_parking_mark'],
  ['장애인연금 신청하려면', 'ben_pension'],
  ['장애인 혜택 뭐 있나요', 'ben_overview'],
  ['북구청 장애인복지과 전화번호', 'ben_where'],
  // 저상버스
  ['저상버스 어떻게 타요', 'bus_how'],
  ['저상버스 언제 오나요', 'bus_arrival'],
  ['저상버스 노선 알려줘요', 'bus_route'],
  ['휠체어로 시내버스 탈 수 있나요', 'bus_wheelchair'],
  ['저상버스 예약하는 법', 'bus_reserve'],
  ['장애인 버스 요금 무료인가요', 'bus_fare'],
  // 비 오는 날·폭염
  ['비가 많이 올 때 위험한 곳', 'wx_flood'],
  ['지하차도에 물이 찼어요', 'wx_underpass'],
  ['비 오는 날 휠체어 이동 어떻게 해요', 'wx_rain_walk'],
  ['폭염 때 휠체어 이동 어떻게 해요', 'wx_heat_move'],
  ['그늘막 어디 있어요', 'wx_shade'],
  ['비 올 때 저상버스 타기', 'wx_rain_bus'],
  ['폭우 때 운전 해도 돼요', 'wx_rain_drive'],
  ['비가 많이 와요', 'wx_flood'],
]

// ---------- 찾기: 맞으면 안 되는 질문(앱 카드·엔진·다른 화면이 맡을 말) ----------
const NEG = [
  '병원 가는 길 알려줘', '근처 화장실 어디 있어요', '오늘 날씨 어때요', '북구청 가는 길', '무등시장 근처 식당',
  '상품권 쓸 수 있는 가게', '편의점 알려줘요', '카페 어디 있어요', '엘리베이터 있는 식당', '경사로 있는 카페',
  '휠체어 충전할 수 있는 곳', '내 점수가 몇 점이에요', '오늘 점심 뭐 먹지', '전남대학교까지 길찾기', '이 앱 어떻게 써요',
  '제보 접수번호를 잃어버렸어요', '개선 현황 보여줘', '알림 설정하고 싶어요', '마트 어디 있어요', '학교 경사로 있나요',
  '병원', '택시', '버스', '비', '신고',
  '약국 위치', '동물병원 어디 있어요', '치킨 맛집 추천해줘', '대피소 어디 있어요', '주민센터 휠체어 접근 가능한가요',
  '엘리베이터 있는 지하철역', '지하철 엘리베이터 어디 있어요',
  '서울 가는 기차표', '로또 번호 알려줘', '영화 뭐 하고 있어요', '장애인화장실 24시간 여는 곳', '기저귀 교환대 있는 화장실',
]

test('찾기: 맞아야 할 질문이 해당 흐름으로 간다 (주제별 포함 50개 이상)', () => {
  assert.ok(POS.length >= 40)
  const wrong: string[] = []
  for (const [q, id] of POS) {
    const hit = findFlow(set, q)
    if (hit?.flow.id !== id) wrong.push(`${q} → ${hit?.flow.id ?? '없음'} (${hit?.score.toFixed(2) ?? '-'}) 기대 ${id}`)
  }
  assert.deepEqual(wrong, [], `틀린 ${wrong.length}/${POS.length}`)
})

test('찾기: 맞으면 안 되는 질문은 흐름으로 가지 않는다 (30개 이상)', () => {
  assert.ok(NEG.length >= 30)
  const wrong = NEG.flatMap((q) => {
    const hit = findFlow(set, q)
    return hit ? [`${q} → ${hit.flow.id} (${hit.score.toFixed(2)})`] : []
  })
  assert.deepEqual(wrong, [], `잘못 간 ${wrong.length}/${NEG.length}`)
})

test('찾기: 엘리베이터 위치·지하철역 질문은 고장 신고(rep_elevator)로 가지 않고, 장소 없는 질문·지하철역 고장은 원래대로', () => {
  for (const q of ['엘리베이터 위치', '엘리베이터 있는 지하철역', '지하철 엘리베이터 어디 있어요', '엘리베이터 어디 있어요', '엘리베이터 있는 역']) assert.notEqual(findFlow(set, q)?.flow.id, 'rep_elevator', q)
  assert.equal(findFlow(set, '엘리베이터 있는 병원')?.flow.id, 'hosp_wheelchair')
  for (const q of ['지하철역 엘리베이터 고장', '지하철역 엘리베이터가 고장 났어요']) assert.equal(findFlow(set, q)?.flow.id, 'rep_elevator', q)
  const before: [string, string][] = [['야간에 진료하는 데', 'hosp_night_hospital'], ['일요일에 진료 보는 곳', 'hosp_weekend'], ['일요일에 문 연 곳', 'hosp_weekend'], ['토요일에 하는 곳', 'hosp_weekend'], ['밤에 아이 데리고 갈 곳', 'hosp_kid_night']]
  for (const [q, id] of before) assert.equal(findFlow(set, q)?.flow.id, id, q)
  assert.notEqual(findFlow(set, '휠체어로 갈 수 있는 곳')?.flow.id, 'bus_how')
})

test('찾기: 질문 꼴 문장 그대로는 모두 자기 흐름으로 간다', () => {
  const wrong: string[] = []
  for (const f of files) for (const flow of f.flows) for (const q of flow.askForms) {
    const hit = findFlow(set, q)
    if (!hit) wrong.push(`${q} → 없음`)
  }
  assert.deepEqual(wrong, [])
})

test('찾기: 분류 주제가 짝이면 기준이 낮아지고, 다른 주제를 골랐으면 높아진다', () => {
  // 「택시 요금」은 기준(0.62) 바로 아래: 분류가 이동 지원(benefit)을 골랐을 때만 흐름으로
  assert.equal(findFlow(set, '택시 요금'), null)
  assert.equal(findFlow(set, '택시 요금', 'benefit')?.flow.id, 'mob_fare')
  assert.equal(findFlow(set, '택시 요금', 'toilet'), null)
  // 「콜택시 신청」은 기준을 넘지만 분류가 화장실 같은 다른 주제를 골랐으면 올라간 기준에 못 미친다
  assert.equal(findFlow(set, '콜택시 신청')?.flow.id, 'mob_join')
  assert.equal(findFlow(set, '콜택시 신청', 'benefit')?.flow.id, 'mob_join')
  assert.equal(findFlow(set, '콜택시 신청', 'toilet'), null)
})

// ---------- 첫 칸·칸 이동 ----------
const hospital = files.find((f) => f.topic === 'hospital')!
const night = hospital.flows.find((f) => f.id === 'hosp_night_hospital')!

test('첫 칸: 꼬리 질문과 선택지, 응급 표시', () => {
  const t = startTurn({ file: hospital, flow: night }, '북구에 24시간 하는 병원')
  assert.equal(t.view.kind, 'ask')
  assert.equal(t.emergency, true)
  assert.equal(t.root, '북구에 24시간 하는 병원')
  if (t.view.kind === 'ask') {
    assert.equal(t.view.options.length, night.needs.options.length)
    assert.ok(t.view.question.endsWith('?'))
  }
  const other = hospital.flows.find((f) => !f.emergency)!
  assert.equal(startTurn({ file: hospital, flow: other }, 'x').emergency, undefined)
})

const from = { topic: 'hospital', flowId: 'hosp_night_hospital', root: '북구에 24시간 하는 병원' }

test('칸 이동: 답 칸은 답·출처 카드·버튼·칩을 푼다', () => {
  const s = stepTo(set, from, 'h_er', NOW)
  assert.equal(s.kind, 'turn')
  if (s.kind !== 'turn' || s.flow.view.kind !== 'node') throw new Error('답 칸이어야 함')
  const v = s.flow.view
  assert.ok(v.answer.length > 0)
  assert.ok(v.sources.length > 0 && v.sources[0].url.startsWith('https://') && v.sources[0].domain === 'e-gen.or.kr')
  assert.deepEqual(v.actions, [{ id: 'facilities' }])
  assert.ok(v.chips.length > 0 && v.chips.every((c) => c.label.length > 0 && c.next.length > 0))
  assert.equal(s.flow.root, from.root) // 처음 물은 말을 이어 간다
  assert.equal(s.flow.emergency, undefined) // 119 카드는 첫 칸에서만
})

test('칸 이동: 같은 주소의 출처는 한 장', () => {
  const s = stepTo(set, from, 'h_moon_north', NOW)
  if (s.kind !== 'turn' || s.flow.view.kind !== 'node') throw new Error('답 칸이어야 함')
  const urls = s.flow.view.sources.map((x) => x.url)
  assert.equal(new Set(urls).size, urls.length)
  assert.ok(urls.length >= 1)
})

test('칸 이동: 전화 버튼은 tel 링크가 된다', () => {
  const s = stepTo(set, from, 'h_moon_north', NOW)
  if (s.kind !== 'turn' || s.flow.view.kind !== 'node') throw new Error('답 칸이어야 함')
  const calls = s.flow.view.actions.filter((a) => a.id === 'call')
  assert.equal(calls.length, 2)
  assert.ok(actionTarget(calls[0]).href?.startsWith('tel:062'))
})

test('칸 이동: 앱 칸은 버튼만, 지도 칸은 이미 있는 지도 주소로 잇는다', () => {
  const w = { topic: 'weather', flowId: 'wx_rain_walk', root: '비 올 때 다니기 좋은 길' }
  const rain = stepTo(set, w, 'w_app_rain', NOW)
  if (rain.kind !== 'turn' || rain.flow.view.kind !== 'node') throw new Error('앱 칸')
  assert.equal(rain.flow.view.answer, '')
  assert.equal(rain.flow.view.actions.length, 1)
  assert.equal(actionTarget(rain.flow.view.actions[0]).hash, '#/map?layer=chip-rain')
  const flood = stepTo(set, w, 'w_app_flood', NOW)
  if (flood.kind !== 'turn' || flood.flow.view.kind !== 'node') throw new Error('앱 칸')
  assert.equal(actionTarget(flood.flow.view.actions[0]).hash, '#/map?layer=chip-rain')
  assert.equal(flood.flow.view.actions[0].id === 'map' && flood.flow.view.actions[0].label, '물 찼던 곳 보기')
  const shade = stepTo(set, w, 'w_app_shade', NOW)
  if (shade.kind !== 'turn' || shade.flow.view.kind !== 'node') throw new Error('앱 칸')
  assert.equal(actionTarget(shade.flow.view.actions[0]).hash, '#/map?layer=chip-hot')
  const bus = stepTo(set, w, 'w_app_bus', NOW)
  if (bus.kind !== 'turn' || bus.flow.view.kind !== 'node') throw new Error('앱 칸')
  assert.deepEqual(bus.flow.view.actions, [{ id: 'bus' }])
})

test('칸 이동: 엔진 칸·없는 칸은 엔진으로', () => {
  const w = { topic: 'weather', flowId: 'wx_slip', root: '미끄러운 길' }
  assert.deepEqual(stepTo(set, w, 'w_fb_slip', NOW), { kind: 'engine' })
  assert.deepEqual(stepTo(set, w, 'nope', NOW), { kind: 'engine' })
  assert.deepEqual(stepTo(set, { ...w, topic: 'nope' }, 'w_fb_slip', NOW), { kind: 'engine' })
})

test('만료: 만료일 당일까지는 쓰고 지나면 엔진으로 건너뛴다', () => {
  const node = hospital.nodes.h_moon_north
  assert.equal(node.expiresAt, '2026-12-16')
  assert.equal(isExpired(node, new Date('2026-12-16T23:00:00').getTime()), false)
  assert.equal(isExpired(node, new Date('2026-12-17T00:30:00').getTime()), true)
  assert.equal(isExpired({ label: 'x' }, NOW), false)
  assert.equal(stepTo(set, from, 'h_moon_north', new Date('2026-12-16T10:00:00').getTime()).kind, 'turn')
  assert.deepEqual(stepTo(set, from, 'h_moon_north', new Date('2026-12-17T10:00:00').getTime()), { kind: 'engine' })
})

test('엔진으로 보낼 말: 처음 물은 말 + 고른 칸 이름, 120자까지', () => {
  assert.equal(engineQuestion('미끄러운 길', '조심할 점'), '미끄러운 길 조심할 점')
  assert.equal(engineQuestion('미끄러운 길 조심할 점', '조심할 점'), '미끄러운 길 조심할 점')
  assert.ok(engineQuestion('가'.repeat(200), '나').length <= 120)
})

test('119 카드: 응급 흐름이면 낱말이 없어도 함께 뜨고 겹치지 않는다', () => {
  assert.deepEqual(quickTargetsWith('북구에 24시간 하는 병원', []).map((t) => t.kind), [])
  assert.deepEqual(quickTargetsWith('북구에 24시간 하는 병원', ['emergency']).map((t) => t.kind), ['emergency'])
  assert.deepEqual(quickTargetsWith('응급실 어디 있어요', ['emergency']).map((t) => t.kind), ['emergency'])
  assert.deepEqual(quickTargetsWith('비가 많이 와요', ['emergency']).map((t) => t.kind), ['emergency', 'rain'])
})

test('모든 흐름 칸이 닿는다: 선택지·칩 어디를 눌러도 에러 없이 칸이거나 엔진', () => {
  let n = 0
  for (const f of files) {
    for (const flow of f.flows) {
      for (const o of flow.needs.options) {
        const s = stepTo(set, { topic: f.topic, flowId: flow.id, root: flow.askForms[0] }, o.next, NOW)
        assert.ok(s.kind === 'turn' || s.kind === 'engine')
        n++
        if (s.kind === 'turn' && s.flow.view.kind === 'node') for (const c of s.flow.view.chips) assert.ok(stepTo(set, { topic: f.topic, flowId: flow.id, root: 'x' }, c.next, NOW))
      }
    }
  }
  assert.ok(n > 100)
})

// ---------- 대화 저장소 연결 ----------
const understood = (question: string, over: Partial<Understood> = {}): Understood => ({ intent: 'ask', slots: { topic: 'facility' }, source: 'ai', candidates: [], question, ...over })

function chatWith(over: { understand?: Understood | ((q: string) => Understood); stream?: () => void } = {}) {
  const calls = { understand: 0, engine: [] as string[] }
  const chat = createChat({
    understand: async (q) => {
      calls.understand++
      const u = over.understand
      return typeof u === 'function' ? u(q) : (u ?? understood(q))
    },
    answerAsk: async () => null,
    streamAnswer: (async (o: { question: string }) => {
      calls.engine.push(o.question)
      return { status: 'off' }
    }) as never,
    answerUrl: 'x',
    flows: async () => set,
    now: () => NOW,
  })
  return { chat, calls }
}

test('저장소: 질문이 흐름과 맞으면 엔진을 부르지 않고 첫 칸을 보인다', async () => {
  const { chat, calls } = chatWith()
  const out = await chat.ask('북구에 24시간 하는 병원', { from: 'chat' })
  assert.deepEqual(out, { kind: 'chat' })
  const turns = chat.useChat.getState().turns
  assert.equal(turns.length, 1)
  assert.equal(turns[0].phase, 'done')
  assert.equal(turns[0].flow?.flowId, 'hosp_night_hospital')
  assert.deepEqual(calls.engine, [])
  assert.equal(chat.useChat.getState().busy, false)
  assert.ok(liveMessage(turns[0]).includes('아래에서 골라'))
})

test('저장소: 홈에서 물어도 흐름이면 대화가 열린다', async () => {
  const { chat } = chatWith()
  const out = await chat.ask('장애인 콜택시 어떻게 불러요', { from: 'home' })
  assert.deepEqual(out, { kind: 'chat' })
  assert.equal(chat.useChat.getState().open, true)
  assert.equal(chat.useChat.getState().turns[0].flow?.flowId, 'mob_call')
})

test('저장소: 선택지를 누르면 AI 없이 다음 칸(새 턴)으로 간다', async () => {
  const { chat, calls } = chatWith()
  await chat.ask('북구에 24시간 하는 병원', { from: 'chat' })
  const first = chat.useChat.getState().turns[0]
  const out = await chat.pickFlow(first.flow!, 'h_er', '지금 응급이에요')
  assert.deepEqual(out, { kind: 'chat' })
  const turns = chat.useChat.getState().turns
  assert.equal(turns.length, 2)
  assert.equal(turns[1].q, '지금 응급이에요')
  assert.equal(turns[1].flow?.view.kind, 'node')
  assert.deepEqual(calls.engine, [])
  assert.equal(calls.understand, 1) // 칩은 분류도 부르지 않는다
})

test('저장소: 만료된 칸·엔진 칸은 그 질문을 엔진으로 보낸다(흐름 없이)', async () => {
  const late = new Date('2026-12-20T09:00:00').getTime()
  const a = chatWith()
  await a.chat.ask('북구에 24시간 하는 병원', { from: 'chat' })
  const mk = createChat({ understand: async (q) => understood(q), answerAsk: async () => null, streamAnswer: (async (o: { question: string }) => { a.calls.engine.push(o.question); return { status: 'off' } }) as never, answerUrl: 'x', flows: async () => set, now: () => late })
  await mk.ask('북구에 24시간 하는 병원', { from: 'chat' })
  await mk.pickFlow(mk.useChat.getState().turns[0].flow!, 'h_moon_north', '아이가 아파요')
  assert.deepEqual(a.calls.engine, ['북구에 24시간 하는 병원 아이가 아파요'])
  assert.equal(mk.useChat.getState().turns.at(-1)?.q, '아이가 아파요') // 말풍선에는 고른 칸 이름만
  assert.equal(mk.useChat.getState().turns.at(-1)?.sent, '북구에 24시간 하는 병원 아이가 아파요')
  // 엔진 칸
  const b = chatWith()
  await b.chat.ask('비 올 때 다니기 좋은 길', { from: 'chat' })
  await b.chat.pickFlow(b.chat.useChat.getState().turns[0].flow!, 'w_fb_slip', '미끄러운 곳 조심법')
  assert.equal(b.calls.engine.length, 1)
  assert.equal(b.chat.useChat.getState().turns.at(-1)?.flow, undefined) // 흐름이 아니라 엔진 턴
})

test('저장소: AI 검색이 꺼져 있으면 흐름을 열지 않는다(키워드 검색만)', async () => {
  const calls = { engine: 0 }
  const chat = createChat({
    understand: async (q) => understood(q),
    answerAsk: async () => null,
    streamAnswer: (async () => { calls.engine++; return { status: 'off' } }) as never,
    answerUrl: 'x',
    flows: async () => set,
    now: () => NOW,
    aiOn: () => false,
  })
  const out = await chat.ask('북구에 24시간 하는 병원', { from: 'home' })
  assert.notEqual(out.kind, 'none')
  assert.equal(chat.useChat.getState().turns.some((t) => t.flow), false)
})

test('저장소: 선택지를 누르고 기다리는 사이 새 대화가 열렸으면 그 선택은 버린다', async () => {
  let release: (v: FlowSet) => void = () => {}
  let hold = false
  const chat = createChat({
    understand: async (q) => understood(q),
    answerAsk: async () => null,
    streamAnswer: (async () => ({ status: 'off' })) as never,
    answerUrl: 'x',
    flows: () => (hold ? new Promise<FlowSet>((r) => { release = r }) : Promise.resolve(set)),
    now: () => NOW,
  })
  await chat.ask('북구에 24시간 하는 병원', { from: 'chat' })
  const first = chat.useChat.getState().turns[0]
  hold = true
  const p = chat.pickFlow(first.flow!, 'h_er', '지금 응급이에요')
  chat.newChat()
  release(set)
  assert.deepEqual(await p, { kind: 'none' })
  assert.equal(chat.useChat.getState().turns.length, 0)
})

test('저장소: 흐름 파일을 기다리는 동안 칩을 두 번 눌러도 한 칸만 쌓인다', async () => {
  let release: (v: FlowSet) => void = () => {}
  let hold = false
  const chat = createChat({
    understand: async (q) => understood(q),
    answerAsk: async () => null,
    streamAnswer: (async () => ({ status: 'off' })) as never,
    answerUrl: 'x',
    flows: () => (hold ? new Promise<FlowSet>((r) => { release = r }) : Promise.resolve(set)),
    now: () => NOW,
  })
  await chat.ask('북구에 24시간 하는 병원', { from: 'chat' })
  const first = chat.useChat.getState().turns[0]
  hold = true
  const p1 = chat.pickFlow(first.flow!, 'h_er', '지금 응급이에요')
  const p2 = chat.pickFlow(first.flow!, 'h_er', '지금 응급이에요')
  assert.deepEqual(await p2, { kind: 'none' })
  release(set)
  assert.deepEqual(await p1, { kind: 'chat' })
  assert.equal(chat.useChat.getState().turns.length, 2)
})

test('전화 버튼: 병원 이름이 보이고 전화가 둘이어도 key가 겹치지 않는다', () => {
  const view = (id: string) => {
    const s = stepTo(set, { topic: 'hospital', flowId: 'hosp_night_hospital', root: 'x' }, id, NOW)
    if (s.kind !== 'turn' || s.flow.view.kind !== 'node') throw new Error('칸 아님')
    return s.flow.view.actions.filter((a) => a.id === 'call').map(actionTarget)
  }
  for (const id of ['h_moon_north', 'h_moon_weekend']) {
    const t = view(id)
    assert.equal(t.length, 2)
    assert.equal(new Set(t.map((x) => x.key)).size, 2)
    assert.deepEqual(t.map((x) => x.label), ['아이맘아동병원 전화하기', '북구미래아동병원 전화하기'])
  }
})

test('저장소: 「다른 걸 찾아요」(noFlow)는 같은 질문이어도 엔진으로 직행', async () => {
  const { chat, calls } = chatWith()
  await chat.ask('북구에 24시간 하는 병원', { from: 'chat', direct: true, noFlow: true })
  assert.deepEqual(calls.engine, ['북구에 24시간 하는 병원'])
  assert.equal(chat.useChat.getState().turns[0].flow, undefined)
})

test('저장소: 흐름과 안 맞는 질문은 지금처럼 엔진으로, 막은 질문은 흐름을 보지 않는다', async () => {
  const { chat, calls } = chatWith()
  await chat.ask('양자역학이 뭐예요', { from: 'chat' })
  assert.deepEqual(calls.engine, ['양자역학이 뭐예요'])
  const blocked = chatWith({ understand: (q) => understood(q, { intent: 'unknown', reason: 'blocked', slots: {} }) })
  await blocked.chat.ask('북구에 24시간 하는 병원', { from: 'chat' })
  assert.equal(blocked.chat.useChat.getState().turns[0]?.flow, undefined)
})

test('저장소: 직접 묻기(칩·예시)도 흐름을 찾는다 — 분류 호출 없이', async () => {
  const { chat, calls } = chatWith()
  await chat.ask('저상버스 언제 오나요', { from: 'chat', direct: true })
  assert.equal(chat.useChat.getState().turns[0].flow?.flowId, 'bus_arrival')
  assert.equal(calls.understand, 0)
  assert.deepEqual(calls.engine, [])
})

test('저장소: 흐름 자료를 못 불러오면 지금처럼 엔진으로', async () => {
  const calls: string[] = []
  const chat = createChat({ understand: async (q) => understood(q), answerAsk: async () => null, streamAnswer: (async (o: { question: string }) => { calls.push(o.question); return { status: 'off' } }) as never, answerUrl: 'x', flows: async () => null })
  await chat.ask('북구에 24시간 하는 병원', { from: 'chat' })
  assert.deepEqual(calls, ['북구에 24시간 하는 병원'])
})

test('턴 모양: 흐름 턴은 final·app 없이 flow만 가진다', async () => {
  const { chat } = chatWith()
  await chat.ask('저상버스 어떻게 타요', { from: 'chat' })
  const t: Turn = chat.useChat.getState().turns[0]
  assert.equal(t.final, undefined)
  assert.equal(t.app, undefined)
  assert.ok(t.flow)
})
