// 실행: node --import ./scripts/registerTs.mjs --test tests/lead.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { leadInput, shouldLead, typedCount, contextOf, fetchLead, turnSummary } from '../src/lib/aiSearch/lead.ts'
import { historyOf, newTurn, appTurn, failTurn } from '../src/lib/aiSearch/chat.ts'
import { verifySlots } from '../src/lib/aiSearch/validate.ts'
import { understand, clearAiCache } from '../src/lib/aiSearch/client.ts'
import type { Understood } from '../src/lib/aiSearch/client.ts'
import type { AskAnswer, Card } from '../src/lib/aiSearch/knowledge.ts'
import type { AppResult, FlowTurn, Turn, AnswerFinal } from '../src/lib/aiSearch/chatTypes.ts'

const U = (intent: Understood['intent'], slots: Understood['slots'] = {}, source: Understood['source'] = 'ai'): Understood => ({ intent, slots, source, candidates: [], question: '질문' })
const card = (n: number, o: Partial<Card> = {}): Card => ({ id: 'c' + n, title: `장소${n}`, answer: `답${n}`, meta: `약 ${n}0m · 주소${n}`, source: '북구', sourceUrl: 'https://x.kr', lat: 35.1234 + n, lng: 126.5678 + n, ...o })
const ANS = (over: Partial<AskAnswer> = {}): AskAnswer => ({ topic: 'toilet', cards: [card(1), card(2)], total: 5, go: [], found: true, ...over })
const app = (r: Understood, ans: AskAnswer | null = null): AppResult => ({ r, ans })

// ---------- leadInput ----------
test('leadInput: 지식 카드 — 주제 이름·제목·답·meta만, 좌표는 없다', () => {
  const i = leadInput(app(U('ask', { topic: 'toilet' }), ANS()))!
  assert.equal(i.kind, '장애인화장실')
  assert.equal(i.total, 5)
  assert.deepEqual(i.cards[0], { title: '장소1', body: '답1', meta: '약 10m · 주소1' })
  assert.equal(i.cards.length, 2)
  const j = JSON.stringify(i)
  assert.ok(!/lat|lng|35\.12|126\.56|sourceUrl/.test(j))
})

test('leadInput: 카드는 3개·글자 수까지만', () => {
  const many = ANS({ cards: [card(1, { title: '가'.repeat(80), answer: '나'.repeat(300), meta: '다'.repeat(100) }), card(2), card(3), card(4)] })
  const i = leadInput(app(U('ask'), many))!
  assert.equal(i.cards.length, 3)
  assert.deepEqual([i.cards[0].title.length, i.cards[0].body!.length, i.cards[0].meta!.length], [40, 120, 60])
})

test('leadInput: 이동 카드 — 라벨·안내 한 장, 바로 가기', () => {
  const i = leadInput(app(U('route', { from: '전남대', to: '북구청' })))!
  assert.equal(i.kind, '바로 가기')
  assert.equal(i.total, undefined)
  assert.equal(i.cards.length, 1)
  assert.equal(i.cards[0].title, '휠체어 길찾기')
  assert.match(i.cards[0].body!, /출발 전남대/)
  const j = leadInput(app(U('bus')))!
  assert.deepEqual(j.cards, [{ title: '저상버스 도착', meta: '저상버스로 가는 길과 타는 정류장에 오는 저상버스 도착 정보를 보는 길찾기' }])
  assert.ok(!/lat|lng/.test(JSON.stringify([i, j])))
})

test('leadInput: 바로 가기 — 화면에서 할 수 있는 일과 물은 장소를 넘긴다(채우지 못한 장소만 직접 넣는다고 밝힘)', () => {
  // 저상버스: 장소를 도착지로 채워 열면 안내 글이 그 장소를 말하고, 「직접 넣어요」는 없다
  const b = leadInput(app(U('bus', { place: '북구청' })))!
  assert.equal(b.cards[0].body, '도착 북구청으로 저상버스 길찾기를 열어요')
  assert.equal(b.cards[0].meta, '저상버스로 가는 길과 타는 정류장에 오는 저상버스 도착 정보를 보는 길찾기')
  // 종류 이름(병원)은 채우지 않으므로 지금처럼 알리고 직접 넣는다고 밝힌다
  const g = leadInput(app(U('bus', { place: '병원' })))!
  assert.equal(g.cards[0].body, '찾는 곳 병원')
  assert.match(g.cards[0].meta!, /도착 정보를 보는 길찾기 · 장소는 화면에서 직접 넣어요$/)
  assert.ok([...g.cards[0].meta!].length <= 60)
  // 길찾기는 안내(noteFor)가 출발·도착을 말하고, 화면 설명이 따로 붙는다
  const r = leadInput(app(U('route', { to: '북구청' })))!
  assert.match(r.cards[0].body!, /도착 북구청으로 길찾기를 열어요/)
  assert.match(r.cards[0].meta!, /길 위 장애요소/)
  assert.ok(!/직접 넣어요/.test(r.cards[0].meta!))
  // 장애인화장실 지도는 안내가 같은 말이라 설명을 붙이지 않는다
  const t = leadInput(app(U('toilet_find')))!
  assert.equal(t.cards[0].meta, undefined)
  // 화면 이동 카드 모두 설명이 있다
  for (const it of ['report_new', 'my_reports', 'agency', 'receipt_lookup', 'progress', 'my_score', 'alerts'] as const) {
    const x = leadInput(app(U(it)))!
    assert.equal(x.kind, '바로 가기')
    assert.match(x.cards[0].meta!, /화면$/, it)
  }
})

test('leadInput: 날씨·모름·이용 안내·못 찾음·키워드 결과는 붙이지 않는다', () => {
  assert.equal(leadInput(app(U('weather'))), null)
  assert.equal(leadInput(app(U('unknown'))), null)
  assert.equal(leadInput(app(U('help'))), null)
  assert.equal(leadInput(app(U('ask'), ANS({ found: false, cards: [] }))), null)
  assert.equal(leadInput(app(U('ask'), ANS({ cards: [] }))), null)
  assert.equal(leadInput(app(U('route', { to: '북구청' }, 'keyword'))), null)
  assert.equal(leadInput(app(U('ask', {}, 'keyword'), ANS())), null)
})

// ---------- shouldLead ----------
test('shouldLead: 응급·위협 질문은 false, 평범한 질문은 true', () => {
  assert.equal(shouldLead('가슴이 너무 아파요'), false)
  assert.equal(shouldLead('누가 따라와요'), false)
  assert.equal(shouldLead('북구청 근처 장애인 화장실'), true)
})

// ---------- typedCount ----------
test('typedCount: 0~len 경계', () => {
  assert.equal(typedCount(10, 0), 0)
  assert.equal(typedCount(10, -5), 0)
  assert.equal(typedCount(10, 27), 0)
  assert.equal(typedCount(10, 28), 1)
  assert.equal(typedCount(10, 280), 10)
  assert.equal(typedCount(10, 99999), 10)
  assert.equal(typedCount(0, 100), 0)
  assert.equal(typedCount(10, 100, 100), 1)
})

// ---------- contextOf·historyOf ----------
const final = (over: Partial<AnswerFinal>): AnswerFinal => ({ kind: 'answer', need: '', answer: '', sources: [], actions: [], followups: [], notice: '', ...over })
const done = (t: Turn, extra: Partial<Turn>): Turn => ({ ...t, phase: 'done', ...extra })
const flow = (view: FlowTurn['view']): FlowTurn => ({ topic: 't', flowId: 'f', root: '원래 질문', view })

test('contextOf: 종류별 요약과 형식', () => {
  assert.equal(contextOf([]), '')
  const eng = done(newTurn(1, '북구청 근처 병원'), { final: final({ answer: '전남대병원이 가까워요. 휠체어 진입로도 있어요.' }) })
  assert.equal(contextOf([eng]), '앞 질문: 북구청 근처 병원 / 앞 답: 전남대병원이 가까워요.')
  const clar = done(newTurn(2, '병원'), { final: final({ kind: 'clarify', clarify: { question: '어느 병원이요?', options: ['가', '나'] } }) })
  assert.equal(contextOf([clar]), '앞 질문: 병원 / 앞 답: 어느 병원이요?')
  const a1 = appTurn(3, '화장실', app(U('ask', { topic: 'toilet' }), ANS()))
  assert.equal(contextOf([a1]), '앞 질문: 화장실 / 앞 답: 장애인화장실 장소1, 장소2')
  const a2 = { ...a1, lead: { text: '가까운 곳이 두 군데 있어요.', at: 1 } }
  assert.equal(contextOf([a2]), '앞 질문: 화장실 / 앞 답: 가까운 곳이 두 군데 있어요.')
  const go = appTurn(4, '길 알려줘', app(U('route', { to: '북구청' })))
  assert.equal(contextOf([go]), '앞 질문: 길 알려줘 / 앞 답: 휠체어 길찾기 · 도착 북구청으로 길찾기를 열어요')
  const fa = done(newTurn(5, '아파요'), { flow: flow({ kind: 'ask', question: '어디가 아프세요?', options: [] }) })
  assert.equal(contextOf([fa]), '앞 질문: 아파요 / 앞 답: 어디가 아프세요?')
  const fn = done(newTurn(6, '병원 안내'), { flow: flow({ kind: 'node', answer: '평일 9시에 열어요. 전화하세요.', sources: [], actions: [], chips: [] }) })
  assert.equal(contextOf([fn]), '앞 질문: 병원 안내 / 앞 답: 평일 9시에 열어요.')
  const fe = done(newTurn(7, '앱 칸'), { flow: flow({ kind: 'node', answer: '', sources: [], actions: [], chips: [] }) })
  assert.equal(contextOf([fe]), '앞 질문: 앱 칸 / 앞 답: 앱 칸')
})

test('contextOf: 160자 이내, 실패·진행 중인 차례는 건너뛴다', () => {
  const long = done(newTurn(1, '가'.repeat(100)), { final: final({ answer: '나'.repeat(300) }) })
  const c = contextOf([long])
  assert.ok(c.length <= 160 && c.startsWith('앞 질문: '))
  const ok = done(newTurn(1, '첫 질문'), { final: final({ answer: '첫 답이에요.' }) })
  assert.equal(contextOf([ok, failTurn(newTurn(2, '실패'), 'error'), newTurn(3, '진행 중')]), '앞 질문: 첫 질문 / 앞 답: 첫 답이에요.')
  assert.equal(contextOf([failTurn(newTurn(2, '실패'), 'error')]), '')
  assert.equal(turnSummary(newTurn(1, 'x')), '')
})

test('historyOf: 앱 카드·질문 흐름 차례도 들어가고 최근 2개만', () => {
  const eng = done(newTurn(1, '질문1'), { final: final({ answer: '답1' }) })
  const a = appTurn(2, '화장실', app(U('ask', { topic: 'toilet' }), ANS()))
  const f = done(newTurn(3, '아파요'), { flow: flow({ kind: 'ask', question: '어디가요?', options: [] }) })
  assert.deepEqual(historyOf([eng, a]), [{ q: '질문1', a: '답1' }, { q: '화장실', a: '장애인화장실 장소1, 장소2' }])
  assert.deepEqual(historyOf([eng, a, f]), [{ q: '화장실', a: '장애인화장실 장소1, 장소2' }, { q: '아파요', a: '어디가요?' }])
  assert.deepEqual(historyOf([appTurn(4, '날씨', app(U('weather')))]), []) // 요약할 게 없으면 넣지 않는다
})

// ---------- fetchLead ----------
const INPUT = leadInput(app(U('ask', { topic: 'toilet' }), ANS()))!
const reply = (status: number, body: unknown) => (async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })) as typeof fetch
const run = (fetchImpl: typeof fetch, extra: object = {}) => fetchLead({ url: 'https://w.test/', question: '화장실', history: [{ q: 'a', a: 'b' }], input: INPUT, fetchImpl, ...extra })

test('fetchLead: 성공이면 글, 그 밖은 모두 null', async () => {
  assert.equal(await run(reply(200, { ok: true, text: '가까운 곳이 있어요.' })), '가까운 곳이 있어요.')
  assert.equal(await run(reply(404, { ok: true, text: '가까운 곳이 있어요.' })), null)
  assert.equal(await run(reply(429, { ok: false })), null)
  assert.equal(await run(reply(502, { ok: false })), null)
  assert.equal(await run(reply(200, { ok: false, text: '가까운 곳이 있어요.' })), null)
  assert.equal(await run(reply(200, '{깨진')), null)
  assert.equal(await run(reply(200, { ok: true, text: '' })), null)
  assert.equal(await run(reply(200, { ok: true, text: '가' })), null)
  assert.equal(await run(reply(200, { ok: true, text: '가'.repeat(141) })), null)
  assert.equal(await run(reply(200, { ok: true, text: '가'.repeat(140) })), '가'.repeat(140))
  assert.equal(await run((async () => { throw new Error('down') }) as typeof fetch), null)
})

test('fetchLead: 보낸 곳·본문(좌표 없음), 시간 제한, 바깥 끊기', async () => {
  let url = ''
  let body = ''
  await run((async (u: string, init: RequestInit) => {
    url = u
    body = String(init.body)
    return new Response(JSON.stringify({ ok: true, text: '네 알겠어요.' }))
  }) as never)
  assert.equal(url, 'https://w.test/lead')
  const sent = JSON.parse(body)
  assert.deepEqual(Object.keys(sent).sort(), ['cards', 'history', 'kind', 'question', 'total'])
  assert.ok(!/lat|lng|35\.12|126\.56/.test(body))
  const never = (() => new Promise(() => {})) as unknown as typeof fetch
  const t0 = Date.now()
  assert.equal(await run(never, { timeoutMs: 30 }), null)
  assert.ok(Date.now() - t0 < 1000)
  const c = new AbortController()
  setTimeout(() => c.abort(), 10)
  assert.equal(await run(never, { signal: c.signal, timeoutMs: 5000 }), null)
  const pre = new AbortController()
  pre.abort()
  assert.equal(await run(reply(200, { ok: true, text: '네 알겠어요.' }), { signal: pre.signal }), null)
})

// ---------- verifySlots·understand: 앞 대화(context) ----------
test('verifySlots: context에 있는 장소는 통과, 어디에도 없으면 버린다', () => {
  const ctx = '앞 질문: 전남대병원 어디 / 앞 답: 전남대병원이 가까워요.'
  assert.deepEqual(verifySlots('route', { to: '전남대병원' }, '거기까지 버스로는?', ctx), { to: '전남대병원' })
  assert.deepEqual(verifySlots('route', { to: '전남대병원' }, '거기까지 버스로는?'), {})
  assert.deepEqual(verifySlots('route', { to: '조선대병원' }, '거기까지 버스로는?', ctx), {})
  assert.deepEqual(verifySlots('report_new', { type: '급경사' }, '거기 신고', '앞 답: 급경사'), {}) // type은 질문만 본다
})

test('understand: context가 본문에 실리고, context가 다르면 캐시를 따로 쓴다', async () => {
  clearAiCache()
  const bodies: Record<string, unknown>[] = []
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body))
    bodies.push(b)
    return new Response(JSON.stringify({ ok: true, intent: 'route', confidence: 0.9, slots: { to: '전남대병원' } }), { status: 200 })
  }) as never
  const o = { url: 'x', enabled: true, fetchImpl }
  const a = await understand('거기까지 버스로는?', { ...o, context: '앞 질문: 병원 / 앞 답: 전남대병원이 가까워요.' })
  assert.equal(bodies.length, 1)
  assert.equal(bodies[0].context, '앞 질문: 병원 / 앞 답: 전남대병원이 가까워요.')
  assert.equal(a.slots.to, '전남대병원')
  await understand('거기까지 버스로는?', { ...o, context: '앞 질문: 병원 / 앞 답: 전남대병원이 가까워요.' })
  assert.equal(bodies.length, 1) // 같은 앞 대화면 캐시
  const b = await understand('거기까지 버스로는?', { ...o, context: '앞 질문: 약국 / 앞 답: 가까운 약국이에요.' })
  assert.equal(bodies.length, 2) // 다른 앞 대화면 따로
  assert.equal(b.slots.to, undefined) // 그 context에도 질문에도 없는 장소는 버린다
  await understand('거기까지 버스로는?', o)
  assert.equal(bodies.length, 3)
  assert.equal('context' in bodies[2], false) // context가 없으면 본문에도 없다
  clearAiCache()
})
