// 실행: node --import ./scripts/registerTs.mjs --test tests/placeCards.test.ts
// 12/4 「자료 카드」: 대화에서 장소 찾기 질문(화장실·편의시설·저상버스·상품권)은 화면 바로 가기 대신 앱 자료 카드로 답하고,
// 「북구청 근처」는 북구청 정류장 좌표 기준 거리로, 다른 장소를 말했으면 내 위치(GPS) 기준 거리를 쓰지 않는다.
// 분류 결과는 12/4 실제 Haiku가 이런 질문에 준 의도(화장실 찾기 → toilet_find, 저상버스 → bus, 조건 붙은 화장실·시설·상품권 → ask)를 흉내 낸다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { askKnowledge, findAnchor, namesPlace, needsAnchor, wantsNearby } from '../src/lib/aiSearch/knowledge.ts'
import type { AskAnswer, KnowledgeData } from '../src/lib/aiSearch/knowledge.ts'
import { isPlaceData, placeTopicOf } from '../src/lib/aiSearch/chat.ts'
import { createChat } from '../src/lib/aiSearch/chatStore.ts'
import { leadInput } from '../src/lib/aiSearch/lead.ts'
import type { Understood } from '../src/lib/aiSearch/client.ts'
import type { PubDataset } from '../src/lib/publicLayers.ts'
import { makeFlowSet } from '../src/lib/aiSearch/flows.ts'
import type { FlowFile } from '../src/lib/aiSearch/flows.ts'

const read = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8')) as PubDataset
const data: KnowledgeData = {
  toilets: read('public/toilets.json'),
  facilities: read('public/facilities.json'),
  vouchers: read('public/vouchers.json'),
  busStops: read('public/bus-stops.json'),
}
const ME = { lat: 35.1771, lng: 126.9035 } // 시험용 내 위치(전남대 근처)
const U = (intent: Understood['intent'], question: string, slots: Understood['slots'] = {}): Understood => ({ intent, slots, source: 'ai', candidates: [], question })
const meters = (meta = '') => {
  const m = /약 ([\d.]+)(km|m)/.exec(meta)
  return m ? Number(m[1]) * (m[2] === 'km' ? 1000 : 1) : NaN
}

// 앱의 answerAsk와 같은 규칙(내 위치는 「근처」이고 다른 장소를 말하지 않았을 때만)으로, 실제 자료에서 찾는다
function answerAskWith(gps: { lat: number; lng: number } | undefined) {
  return async (question: string, slots: { topic?: string; query?: string }): Promise<AskAnswer | null> => {
    const origin = gps && wantsNearby(question) && !namesPlace(question) ? gps : undefined
    return askKnowledge(question, { topic: slots.topic, query: slots.query, data, origin })
  }
}

type Leads = { kind: string; cards: { title: string; body?: string; meta?: string }[] }[]
function chatWith(r: Understood, gps: { lat: number; lng: number } | null = ME) {
  const leads: Leads = []
  let engine = 0
  const c = createChat({
    understand: async () => r,
    answerAsk: answerAskWith(gps ?? undefined),
    streamAnswer: async () => {
      engine++
      return { status: 'off' }
    },
    answerUrl: 'https://x.test',
    now: () => 1,
    aiOn: () => true,
    lead: async (o) => {
      leads.push({ kind: o.input.kind, cards: o.input.cards })
      return '한마디예요.'
    },
  })
  return { c, leads, engine: () => engine }
}

// ---------- 장소 질문 → 자료 카드(4주제, 위치 있음·없음 섞음) ----------
const PLACE_CASES: { q: string; r: Understood; gps?: boolean; topic: string; near?: string }[] = [
  { q: '북구청 근처 장애인 화장실', r: U('toilet_find', '북구청 근처 장애인 화장실'), topic: 'toilet', near: '북구청 정류장' },
  { q: '근처 장애인화장실 어디 있어요', r: U('toilet_find', '근처 장애인화장실 어디 있어요'), gps: true, topic: 'toilet', near: '내 위치' },
  { q: '용봉동 장애인 화장실 어디예요', r: U('toilet_find', '용봉동 장애인 화장실 어디예요'), topic: 'toilet' },
  { q: '24시간 여는 장애인 화장실', r: U('ask', '24시간 여는 장애인 화장실', { topic: 'toilet', query: '24시간' }), topic: 'toilet' },
  { q: '전남대 근처 경사로 있는 식당', r: U('ask', '전남대 근처 경사로 있는 식당', { topic: 'facility', query: '식당' }), topic: 'facility', near: '전남대 정류장' },
  { q: '엘리베이터 있는 병원', r: U('ask', '엘리베이터 있는 병원', { topic: 'facility', query: '병원' }), topic: 'facility' },
  { q: '북구청 근처 저상버스 정류장', r: U('bus', '북구청 근처 저상버스 정류장', { place: '북구청' }), topic: 'bus', near: '북구청 정류장' },
  { q: '가까운 저상버스', r: U('bus', '가까운 저상버스'), gps: true, topic: 'bus', near: '내 위치' },
  { q: '용봉동 버스정류장 어디 있어요', r: U('bus', '용봉동 버스정류장 어디 있어요', { place: '용봉동' }), topic: 'bus' },
  { q: '북구청 근처 상품권 가맹점', r: U('ask', '북구청 근처 상품권 가맹점', { topic: 'voucher', query: '가맹점' }), topic: 'voucher', near: '북구청 정류장' },
  { q: '상품권 쓸 수 있는 식당', r: U('ask', '상품권 쓸 수 있는 식당', { topic: 'voucher', query: '식당' }), topic: 'voucher' },
]

test('장소 질문 11개(화장실 4·편의시설 2·저상버스 3·상품권 2)는 대화에서 앱 자료 카드로 답하고, 한마디도 자료 카드로 부른다', async () => {
  const topics = new Set<string>()
  for (const p of PLACE_CASES) {
    const { c, leads, engine } = chatWith(p.r, p.gps ? ME : null)
    await c.ask(p.q, { from: 'chat' })
    const t = c.useChat.getState().turns[0]
    const ans = t.app?.ans
    assert.ok(isPlaceData(ans ?? null), `${p.q}: 자료 카드가 아님`)
    assert.equal(ans!.topic, p.topic, p.q)
    assert.equal(ans!.near, p.near, `${p.q}: 거리 기준`)
    assert.equal(engine(), 0, `${p.q}: 엔진으로 가면 안 됨`)
    assert.equal(leads.length, 1, p.q)
    assert.notEqual(leads[0].kind, '바로 가기', `${p.q}: 한마디가 바로 가기 카드로 감`)
    assert.equal(t.lead?.text, '한마디예요.')
    topics.add(ans!.topic!)
  }
  assert.deepEqual([...topics].sort(), ['bus', 'facility', 'toilet', 'voucher'])
})

test('「북구청 근처」: 북구청 정류장 기준 가까운 순, 카드에 기준이 보이고 내 위치(GPS)는 쓰지 않는다', async () => {
  const { c, leads } = chatWith(U('toilet_find', '북구청 근처 장애인 화장실'), ME)
  await c.ask('북구청 근처 장애인 화장실', { from: 'chat' })
  const ans = c.useChat.getState().turns[0].app!.ans!
  const ds = ans.cards.map((x) => meters(x.meta))
  assert.ok(ans.cards.every((x) => x.meta?.startsWith('북구청 정류장에서 약 ')), JSON.stringify(ans.cards.map((x) => x.meta)))
  assert.deepEqual([...ds].sort((a, b) => a - b), ds)
  assert.ok(ds[0] < 500, '북구청 가까이 있는 곳이어야 한다')
  assert.ok(ans.cards.every((x) => /장애인용 시설 \d+개/.test(x.answer)))
  assert.ok(leads[0].cards[0].meta?.startsWith('북구청 정류장에서'))
  // 지도 버튼은 북구청 정류장을 가운데로
  assert.ok(ans.go[0].hash.includes('lat=35.17'))
})

test('내 위치 기준 거리는 한마디에 「지금 위치에서」를 붙여 보낸다(화면 카드는 그대로 「약 …m」)', async () => {
  const { c, leads } = chatWith(U('toilet_find', '근처 장애인화장실 어디 있어요'), ME)
  await c.ask('근처 장애인화장실 어디 있어요', { from: 'chat' })
  const ans = c.useChat.getState().turns[0].app!.ans!
  assert.ok(ans.cards.every((x) => /^약 [\d.]+(m|km)/.test(x.meta ?? '')))
  assert.ok(leads[0].cards.every((x) => x.meta?.startsWith('지금 위치에서 약 ')))
  // 다른 장소 기준(정류장)일 때는 덧붙이지 않는다
  const i = leadInput({ r: U('toilet_find', 'q'), ans: { ...ans, near: '북구청 정류장', cards: [{ ...ans.cards[0], meta: '북구청 정류장에서 약 70m' }] } })!
  assert.equal(i.cards[0].meta, '북구청 정류장에서 약 70m')
})

test('화장실 카드에 자료의 개방 시간(상시 개방·09:00~18:00 개방)이 보인다', () => {
  const a = askKnowledge('장애인 화장실', { topic: 'toilet', data })
  const all = askKnowledge('용봉동 장애인 화장실', { topic: 'toilet', data })
  for (const x of [...a.cards, ...all.cards]) assert.ok(/상시 개방|\d{2}:\d{2}.*개방/.test(x.answer), x.answer)
})

// ---------- 이동이 목적이면 이동 카드 그대로 ----------
const MOVE_CASES: { q: string; r: Understood; gps?: boolean }[] = [
  { q: '거기까지 버스로는?', r: U('bus', '거기까지 버스로는?', { place: '북구청' }) }, // 앞 대화에서 이어받은 장소
  { q: '북구청 가는 저상버스', r: U('bus', '북구청 가는 저상버스', { place: '북구청' }) },
  { q: '저상버스 언제 와요', r: U('bus', '저상버스 언제 와요') },
  { q: '저상버스 도착 시간 알려줘요', r: U('bus', '저상버스 도착 시간 알려줘요') },
  { q: '전남대에서 북구청까지 휠체어로 가는 길', r: U('route', '전남대에서 북구청까지 휠체어로 가는 길', { from: '전남대', to: '북구청' }) },
  { q: '가까운 저상버스', r: U('bus', '가까운 저상버스'), gps: false }, // 위치를 모르면 정류장 자료가 없어 이동 카드
]

test('이동이 목적인 질문 6개는 이동 카드 그대로(자료를 붙이지 않고 한마디는 바로 가기)', async () => {
  for (const m of MOVE_CASES) {
    const { c, leads } = chatWith(m.r, m.gps === false ? null : ME)
    await c.ask(m.q, { from: 'chat' })
    const t = c.useChat.getState().turns[0]
    assert.equal(t.app?.ans, null, `${m.q}: 자료 카드가 붙으면 안 됨`)
    assert.equal(t.app?.r.intent, m.r.intent)
    assert.equal(leads[0]?.kind, '바로 가기', m.q)
  }
})

test('placeTopicOf: 화장실 찾기는 화장실, 정류장 찾기만 버스, 그 밖·키워드 분류는 null', () => {
  assert.equal(placeTopicOf(U('toilet_find', '근처 장애인화장실 어디 있어요')), 'toilet')
  assert.equal(placeTopicOf(U('bus', '저상버스 타는 곳')), 'bus')
  assert.equal(placeTopicOf(U('bus', '용봉동 버스정류장', { place: '용봉동' })), 'bus')
  for (const r of MOVE_CASES.slice(0, 5).map((m) => m.r)) assert.equal(placeTopicOf(r), null, r.question)
  for (const i of ['report_new', 'my_reports', 'agency', 'weather', 'ask', 'unknown'] as const) assert.equal(placeTopicOf(U(i, '근처 화장실')), null, i)
  assert.equal(placeTopicOf({ ...U('toilet_find', '화장실'), source: 'keyword' }), null)
})

test('홈 검색 카드(from home)는 그대로 이동 카드, 자료가 「저상버스 도착 정보」 고정 안내뿐이면 이동 카드', async () => {
  const { c } = chatWith(U('toilet_find', '근처 장애인화장실 어디 있어요'), ME)
  const out = await c.ask('근처 장애인화장실 어디 있어요', { from: 'home' })
  assert.equal(out.kind, 'app')
  assert.equal(out.kind === 'app' ? out.result.ans : 'x', null)
  const fixed = askKnowledge('저상버스', { topic: 'bus', data })
  assert.equal(fixed.cards[0].id, 'bus-screen')
  assert.equal(isPlaceData(fixed), false)
})

// ---------- 기준 장소 판단 ----------
test('기준 장소: 정류장 이름과 같은 말만 기준점, 내 위치 말·넓은 지역·흩어진 같은 이름은 기준점이 아니다', () => {
  assert.equal(findAnchor('북구청 근처 장애인 화장실', data.busStops)?.name, '북구청')
  assert.equal(findAnchor('북구청에서 가까운 화장실', data.busStops)?.name, '북구청')
  assert.equal(findAnchor('북구청근처 화장실', data.busStops)?.name, '북구청')
  assert.equal(findAnchor('말바우시장 근처 화장실', data.busStops)?.name, '말바우시장') // 방향별 정류장(서·남·동)을 하나로
  assert.equal(findAnchor('내 근처 화장실', data.busStops), null)
  assert.equal(findAnchor('여기서 가까운 화장실', data.busStops), null)
  assert.equal(findAnchor('용봉동 근처 화장실', data.busStops), null) // 동은 주소로 거른다
  assert.equal(findAnchor('월산 근처 화장실', data.busStops), null) // 같은 이름 정류장이 4km 넘게 떨어져 있다
  assert.equal(findAnchor('집 근처 화장실', data.busStops), null)
  assert.equal(findAnchor('북구청 화장실', data.busStops), null) // 「근처」가 없으면 기준점 대신 이름으로 거른다
  assert.equal(namesPlace('근처 장애인 화장실'), false)
  assert.equal(namesPlace('제일 가까운 화장실'), false)
  assert.equal(namesPlace('내 근처 화장실'), false)
  assert.equal(namesPlace('북구청 근처 화장실'), true)
  assert.equal(namesPlace('집 근처 화장실'), true)
  assert.equal(namesPlace('용봉동 화장실'), true)
  assert.equal(needsAnchor('북구청 근처 화장실', ['toilet']), true)
  assert.equal(needsAnchor('근처 화장실', ['toilet']), false)
  assert.equal(needsAnchor('북구청 근처 혜택', ['benefit']), false)
})

test('다른 장소를 말했는데 기준점을 못 찾으면 내 위치가 있어도 거리를 쓰지 않는다', () => {
  const area = askKnowledge('용봉동 근처 장애인 화장실', { topic: 'toilet', data, origin: ME })
  assert.ok(area.found && area.cards.every((x) => !/약 [\d.]+(m|km)/.test(x.meta ?? '') && /용봉동/.test(`${x.title} ${x.meta}`)))
  assert.equal(area.near, undefined)
  const home = askKnowledge('집 근처 장애인 화장실', { topic: 'toilet', data, origin: ME })
  assert.ok(home.cards.every((x) => !/약 [\d.]+(m|km)/.test(x.meta ?? '')))
  // 내 위치를 말하면 그대로 내 위치 기준
  const mine = askKnowledge('내 근처 장애인 화장실', { topic: 'toilet', data, origin: ME })
  assert.equal(mine.near, '내 위치')
})

test('정류장: 기준 정류장 자신에는 거리를 쓰지 않고, 기준점이 북구에서 멀면 거리 목록을 보이지 않는다', () => {
  const a = askKnowledge('북구청 근처 저상버스 정류장', { topic: 'bus', data })
  assert.equal(a.cards[0].title, '북구청')
  assert.ok(!/약 /.test(a.cards[0].meta ?? ''))
  assert.ok(a.cards.slice(1).every((x) => x.meta?.startsWith('북구청 정류장에서 약 ')))
  const far = askKnowledge('가까운 저상버스', { topic: 'bus', data, origin: { lat: 37.5665, lng: 126.978 } }) // 서울
  assert.equal(far.cards[0].id, 'bus-screen')
})

// ---------- 미리 만든 질문 흐름과의 순서 ----------
test('장소·「근처」가 있는 장소 질문은 흐름의 되묻기보다 자료 카드, 장소가 없으면 흐름 그대로', async () => {
  const files = ['hospital', 'mobility', 'report', 'benefits-apply', 'bus', 'weather'].map((n) => JSON.parse(readFileSync(new URL(`../data/flows/${n}.json`, import.meta.url), 'utf8')) as FlowFile)
  const set = makeFlowSet(files)
  const run = async (r: Understood) => {
    const c = createChat({ understand: async () => r, answerAsk: answerAskWith(ME), streamAnswer: async () => ({ status: 'off' }), answerUrl: 'x', flows: async () => set, now: () => 1, aiOn: () => true, lead: async () => null })
    await c.ask(r.question, { from: 'chat' })
    return c.useChat.getState().turns[0]
  }
  // 12/4 실제 Haiku: 「북구청 근처 저상버스 정류장」 → ask/bus. 예전에는 저상버스 흐름이 「무엇을 찾으세요?」로 되물었다.
  const near = await run(U('ask', '북구청 근처 저상버스 정류장', { topic: 'bus', query: '저상버스 정류장' }))
  assert.equal(near.flow, undefined)
  assert.equal(near.app?.ans?.near, '북구청 정류장')
  assert.equal(near.app?.ans?.cards[0].title, '북구청')
  // 장소 말이 없으면 예전처럼 흐름
  const plain = await run(U('ask', '저상버스 정류장 어디서 확인해요', { topic: 'bus', query: '정류장' }))
  assert.ok(plain.flow, '흐름이 떠야 한다')
  // 장소가 있어도 앱 자료가 답하지 못하는 조건(24시간)이면 예전처럼 흐름
  const night = await run(U('ask', '북구청 근처 24시간 하는 병원', { topic: 'facility', query: '병원' }))
  assert.ok(night.flow, '병원 흐름이 떠야 한다')
})

test('한마디 입력: 「북구청 근처 정류장」의 북구청 정류장 자신은 「기준 정류장」으로 보낸다(화면 카드는 그대로)', () => {
  const ans = askKnowledge('북구청 근처 저상버스 정류장', { topic: 'bus', data })
  const i = leadInput({ r: U('ask', '북구청 근처 저상버스 정류장', { topic: 'bus' }), ans })!
  assert.equal(i.cards[0].title, '북구청')
  assert.ok(i.cards[0].meta?.startsWith('기준 정류장 · '))
  assert.ok(!ans.cards[0].meta?.includes('기준 정류장'))
  assert.ok(i.cards[1].meta?.startsWith('북구청 정류장에서 약 '))
})
