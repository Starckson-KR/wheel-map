// 실행: node --import ./scripts/registerTs.mjs --test tests/aiChat.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSseParser, verifyEvent, streamAnswer } from '../src/lib/aiSearch/answerClient.ts'
import { applyEvent, newTurn, historyOf, shouldUseEngine, actionTarget, splitLead, failTurn, shownActions, classifyFailure } from '../src/lib/aiSearch/chat.ts'
import { leaveChat } from '../src/lib/aiSearch/leave.ts'
import { createChat } from '../src/lib/aiSearch/chatStore.ts'
import type { AnswerEvent, AnswerFinal, Turn } from '../src/lib/aiSearch/chatTypes.ts'
import type { Understood } from '../src/lib/aiSearch/client.ts'
import type { AskAnswer } from '../src/lib/aiSearch/knowledge.ts'

// ---------- SSE 나누기 ----------
function parse(chunks: string[]) {
  const got: [string, string][] = []
  const p = createSseParser((n, d) => got.push([n, d]))
  for (const c of chunks) p.feed(c)
  p.end()
  return got
}

test('SSE: 조각이 어디서 끊겨도 같은 결과', () => {
  const whole = 'event: need\ndata: {"a":1}\n\nevent: delta\ndata: {"b":2}\n\n'
  const want = parse([whole])
  assert.deepEqual(want, [['need', '{"a":1}'], ['delta', '{"b":2}']])
  for (let i = 1; i < whole.length; i++) assert.deepEqual(parse([whole.slice(0, i), whole.slice(i)]), want, `자른 위치 ${i}`)
  assert.deepEqual(parse([...whole]), want) // 한 글자씩
})

test('SSE: CRLF와 \\r 경계, 주석, 여러 data 줄', () => {
  const s = ': 연결\r\nevent: x\r\ndata: 가\r\ndata: 나\r\n\r\n'
  assert.deepEqual(parse([s]), [['x', '가\n나']])
  assert.deepEqual(parse([s.slice(0, s.indexOf('\n')), s.slice(s.indexOf('\n'))]), [['x', '가\n나']]) // \r과 \n 사이에서 끊김
  assert.deepEqual(parse(['event: a\ndata: 1\n\nevent: b\ndata: 2\n\n']), [['a', '1'], ['b', '2']]) // 한 번에 여러 개
})

// ---------- 조각 검증 ----------
const goodDone = {
  type: 'done',
  kind: 'answer',
  need: '버스 확인',
  answer: '답이에요.',
  sources: [{ name: '시청', domain: 'gwangju.go.kr', url: 'https://www.gwangju.go.kr/a', title: '안내' }],
  actions: [{ id: 'call', phone: '062-123-4567' }, { id: 'route', to: '전남대학교' }],
  followups: ['더 있어요?'],
  notice: '',
}

test('verifyEvent: 정상 done과 걸러내기', () => {
  const e = verifyEvent('done', JSON.stringify(goodDone)) as Extract<AnswerEvent, { type: 'done' }>
  assert.equal(e.kind, 'answer')
  assert.equal(e.sources.length, 1)
  assert.equal(e.actions.length, 2)
  const bad = {
    ...goodDone,
    sources: [
      { name: 'a', domain: 'x.kr', url: 'http://x.kr/a', title: '' }, // https 아님
      { name: 'b', domain: 'x.kr', url: 'https://evil.com/x.kr', title: '' }, // 호스트 다름
      { name: 'c', domain: 'x.kr', url: 'https://notx.kr/', title: '' }, // 하위 아님
      { name: 'd', domain: 'x.kr', url: 'https://a.x.kr/', title: '' },
    ],
    actions: [{ id: 'hack' }, { id: 'call', phone: 'abc' }, { id: 'route', to: '<script>' }, { id: 'bus' }],
    followups: ['가', 3, 'x'.repeat(41), '나', '다', '라'],
  }
  const f = verifyEvent('done', JSON.stringify(bad)) as Extract<AnswerEvent, { type: 'done' }>
  assert.deepEqual(f.sources.map((s) => s.name), ['d'])
  assert.deepEqual(f.actions, [{ id: 'route' }, { id: 'bus' }])
  assert.deepEqual(f.followups, ['가', '나', '다'])
})

test('verifyEvent: 같은 사이트 출처는 한 번만', () => {
  const twice = {
    ...goodDone,
    sources: [
      { name: '법령', domain: 'law.go.kr', url: 'https://www.law.go.kr/a', title: '' },
      { name: '정부24', domain: 'gov.kr', url: 'https://www.gov.kr/b', title: '' },
      { name: '법령', domain: 'law.go.kr', url: 'https://www.law.go.kr/c', title: '' },
    ],
  }
  const e = verifyEvent('done', JSON.stringify(twice)) as Extract<AnswerEvent, { type: 'done' }>
  assert.deepEqual(e.sources.map((s) => s.url), ['https://www.law.go.kr/a', 'https://www.gov.kr/b'])
})

test('verifyEvent: 깨진 것·모르는 종류·타입 틀림은 null', () => {
  assert.equal(verifyEvent('delta', '{깨짐'), null)
  assert.equal(verifyEvent('mystery', '{}'), null)
  assert.equal(verifyEvent('delta', '{"text":3}'), null)
  assert.equal(verifyEvent('done', '{"kind":"weird"}'), null)
  assert.equal(verifyEvent('error', '{"reason":"x"}'), null)
  assert.equal(verifyEvent('status', '{"phase":"reading","sites":"x"}'), null)
  assert.deepEqual(verifyEvent('reset', '{}'), { type: 'reset' })
})

test('verifyEvent: clarify에 질문·선택지가 없으면 not_found로 내림', () => {
  const base = { ...goodDone, kind: 'clarify', answer: '' }
  const no = verifyEvent('done', JSON.stringify({ ...base, clarify: { question: '어느 쪽?', options: ['하나'] } })) as Extract<AnswerEvent, { type: 'done' }>
  assert.equal(no.kind, 'not_found')
  assert.equal(no.clarify, undefined)
  const ok = verifyEvent('done', JSON.stringify({ ...base, clarify: { question: '어느 쪽?', options: ['가', '나'] } })) as Extract<AnswerEvent, { type: 'done' }>
  assert.equal(ok.kind, 'clarify')
  assert.deepEqual(ok.clarify?.options, ['가', '나'])
})

// ---------- streamAnswer ----------
const enc = new TextEncoder()
function sse(parts: string[], chunkSize?: number): Response {
  const bytes = enc.encode(parts.join(''))
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      if (!chunkSize) c.enqueue(bytes)
      else for (let i = 0; i < bytes.length; i += chunkSize) c.enqueue(bytes.slice(i, i + chunkSize))
      c.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}
const ev = (name: string, o: object) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...o })}\n\n`
const json = (status: number, o: object) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } })

function run(fetchImpl: typeof fetch, extra: Partial<Parameters<typeof streamAnswer>[0]> = {}) {
  const log: string[] = []
  const p = streamAnswer({
    url: 'https://x.test/',
    question: '질문',
    history: [],
    fetchImpl,
    onOpen: () => log.push('open'),
    onEvent: (e) => log.push(e.type),
    ...extra,
  })
  return { p, log }
}

test('streamAnswer: 404·405·503 not_configured → off', async () => {
  assert.deepEqual(await run(async () => json(404, { ok: false, error: 'not_found' })).p, { status: 'off' })
  assert.deepEqual(await run(async () => json(503, { ok: false, error: 'not_configured' })).p, { status: 'off' })
  assert.deepEqual(await run(async () => json(400, { ok: false, error: 'not_configured' })).p, { status: 'off' })
  assert.deepEqual(await run(async () => json(400, { ok: false, error: 'bad_question' })).p, { status: 'fail', reason: 'error' })
})

test('streamAnswer: 429 → limit, 500 → error, 비스트림 200 → error', async () => {
  assert.deepEqual(await run(async () => json(429, { ok: false, error: 'rate_limited' })).p, { status: 'fail', reason: 'limit' })
  assert.deepEqual(await run(async () => json(500, {})).p, { status: 'fail', reason: 'error' })
  const r = run(async () => json(200, { ok: true }))
  assert.deepEqual(await r.p, { status: 'fail', reason: 'error' })
  assert.deepEqual(r.log, []) // 열렸다고 알리지 않음
})

test('streamAnswer: 정상 흐름(작게 쪼개도) onOpen→조각→done', async () => {
  let sent: { url: string; body: unknown } | null = null
  const f = (async (url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(String(init.body)) }
    return sse([ev('need', { text: '필요' }), ev('status', { phase: 'searching', query: 'q' }), ev('delta', { text: '안' }), ev('done', goodDone)], 7)
  }) as unknown as typeof fetch
  const r = run(f, { history: [{ q: 'a', a: 'b' }] })
  const out = await r.p
  assert.equal(out.status, 'done')
  assert.deepEqual(r.log, ['open', 'need', 'status', 'delta', 'done'])
  assert.equal(sent!.url, 'https://x.test/answer')
  assert.deepEqual(sent!.body, { question: '질문', history: [{ q: 'a', a: 'b' }] })
})

test('streamAnswer: error 조각 3종', async () => {
  for (const [reason, want] of [['timeout', 'timeout'], ['busy', 'busy'], ['upstream', 'error']] as const) {
    const out = await run(async () => sse([ev('delta', { text: '안' }), ev('error', { reason })])).p
    assert.deepEqual(out, { status: 'fail', reason: want })
  }
})

test('streamAnswer: done 없이 끝나면 error', async () => {
  assert.deepEqual(await run(async () => sse([ev('delta', { text: '안' })])).p, { status: 'fail', reason: 'error' })
})

test('streamAnswer: 머리가 안 오면 timeout, 바깥 중단은 error', async () => {
  const hang = ((_u: string, init: RequestInit) =>
    new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch
  assert.deepEqual(await run(hang, { headTimeoutMs: 20 }).p, { status: 'fail', reason: 'timeout' })
  const ctl = new AbortController()
  const r = run(hang, { signal: ctl.signal })
  setTimeout(() => ctl.abort(), 10)
  assert.deepEqual(await r.p, { status: 'fail', reason: 'error' })
})

// ---------- applyEvent ----------
const doneEv = (o: Partial<AnswerFinal> = {}): AnswerEvent => ({ type: 'done', kind: 'answer', need: 'n', answer: '최종 답이에요.', sources: [], actions: [], followups: [], notice: '', ...o })

test('applyEvent: need→searching→reading→delta→reset→delta→done', () => {
  let t = newTurn(1, '질문')
  t = applyEvent(t, { type: 'need', text: '필요' })
  t = applyEvent(t, { type: 'need', text: '또' })
  assert.deepEqual(t.steps, [{ text: '필요', done: true }])
  t = applyEvent(t, { type: 'status', phase: 'searching', query: 'q' })
  t = applyEvent(t, { type: 'status', phase: 'searching', query: 'q2' })
  assert.deepEqual(t.steps, [{ text: '필요', done: true }, { text: '공공 사이트 보는 중', done: false }])
  t = applyEvent(t, { type: 'status', phase: 'reading', sites: [{ name: '시청', domain: 'a.kr' }, { name: '시청', domain: 'a.kr' }, { name: '구청', domain: 'b.kr' }] })
  assert.deepEqual(t.steps.map((s) => s.text), ['필요', '시청 읽음', '구청 읽음'])
  t = applyEvent(t, { type: 'status', phase: 'searching', query: 'q3' })
  t = applyEvent(t, { type: 'delta', text: '안녕' })
  assert.equal(t.steps.some((s) => !s.done), false) // 끝나지 않은 줄은 글이 흐르면 사라짐
  t = applyEvent(t, { type: 'delta', text: '하세요' })
  assert.equal(t.text, '안녕하세요')
  t = applyEvent(t, { type: 'reset' })
  assert.equal(t.text, '')
  t = applyEvent(t, { type: 'delta', text: '다시' })
  t = applyEvent(t, doneEv())
  assert.equal(t.phase, 'done')
  assert.equal(t.text, '최종 답이에요.')
  assert.deepEqual(t.steps, [])
  assert.equal(t.final?.kind, 'answer')
})

test('applyEvent: not_found면 흘린 글이 지워진다', () => {
  let t = applyEvent(newTurn(1, 'q'), { type: 'delta', text: '추측 글' })
  t = applyEvent(t, doneEv({ kind: 'not_found', answer: '' }))
  assert.equal(t.text, '')
  assert.equal(t.final?.kind, 'not_found')
})

// ---------- historyOf ----------
test('historyOf: 최근 2개, clarify 포함, 실패·앱 턴 제외', () => {
  const mk = (id: number, final?: Partial<AnswerFinal>, phase: Turn['phase'] = 'done'): Turn => ({ ...newTurn(id, `q${id}`), phase, final: final ? ({ ...(doneEv() as AnswerFinal), ...final }) : undefined })
  const turns: Turn[] = [
    mk(1, { answer: 'a1' }),
    mk(2, { kind: 'clarify', answer: '', clarify: { question: '어느?', options: ['가', '나'] } }),
    mk(3, undefined, 'failed'),
    mk(4, { kind: 'not_found', answer: '' }),
    mk(5, { answer: 'a5' }),
    { ...newTurn(6, 'app'), phase: 'done' },
  ]
  assert.deepEqual(historyOf(turns), [{ q: 'q2', a: '어느?' }, { q: 'q5', a: 'a5' }])
  assert.deepEqual(historyOf([failTurn(newTurn(1, 'x'), 'limit')]), [])
})

// ---------- shouldUseEngine ----------
const U = (intent: Understood['intent'], source: Understood['source'] = 'ai', reason?: Understood['reason'], topic?: string): Understood => ({ intent, slots: topic ? { topic } : {}, source, reason, candidates: [], question: 'q' })
const A = (topic: AskAnswer['topic'], found: boolean): AskAnswer => ({ topic, cards: [], total: 0, go: [], found })

test('shouldUseEngine', () => {
  assert.equal(shouldUseEngine(U('route'), null), false)
  assert.equal(shouldUseEngine(U('weather'), null), false)
  assert.equal(shouldUseEngine(U('unknown', 'keyword', 'blocked'), null), false)
  assert.equal(shouldUseEngine(U('ask', 'keyword', 'off'), null), false) // 키워드 폴백
  assert.equal(shouldUseEngine(U('unknown', 'keyword', 'timeout'), null), false)
  assert.equal(shouldUseEngine(U('ask'), null), true)
  assert.equal(shouldUseEngine(U('unknown'), null), true)
  assert.equal(shouldUseEngine(U('ask', 'ai', undefined, 'toilet'), A('toilet', true)), false) // 분류가 고른 장소 주제에서 찾음 → 앱 자료
  assert.equal(shouldUseEngine(U('ask', 'ai', undefined, 'toilet'), A('toilet', false)), true)
  assert.equal(shouldUseEngine(U('ask', 'ai', undefined, 'benefit'), A('benefit', true)), true)
  assert.equal(shouldUseEngine(U('ask', 'ai', undefined, 'benefit'), A('facility', true)), true) // 낱말(병원)로 짐작한 주제는 믿지 않는다
  assert.equal(shouldUseEngine(U('unknown'), A('bus', true)), true)
})

// ---------- actionTarget ----------
test('actionTarget: 8종', () => {
  const t = (a: Parameters<typeof actionTarget>[0]) => actionTarget(a)
  assert.deepEqual(t({ id: 'call', phone: '062-123-4567' }), { key: 'call-062-123-4567', label: '062-123-4567 전화하기', icon: 'phone', href: 'tel:062-123-4567', primary: true })
  assert.equal(t({ id: 'route' }).hash, '#/map?go=route')
  assert.match(t({ id: 'route', to: '전남대학교' }).hash!, /^#\/map\?go=route.*to=/)
  assert.equal(t({ id: 'route' }).label, '길찾기 열기')
  assert.deepEqual([t({ id: 'bus' }).label, t({ id: 'bus' }).icon, t({ id: 'bus' }).hash], ['저상버스 도착', 'bus', '#/map?go=route&mode=bus'])
  assert.deepEqual([t({ id: 'facilities' }).label, t({ id: 'facilities' }).icon, t({ id: 'facilities' }).hash], ['편의시설 지도 보기', 'layers', '#/map?layer=facility'])
  assert.deepEqual([t({ id: 'report_new' }).label, t({ id: 'report_new' }).icon, t({ id: 'report_new' }).hash], ['제보하기', 'flag', '#/map?go=report'])
  assert.deepEqual([t({ id: 'my_reports' }).label, t({ id: 'my_reports' }).icon, t({ id: 'my_reports' }).hash], ['내 제보', 'list', '#/report?section=mine'])
  assert.deepEqual([t({ id: 'agency' }).label, t({ id: 'agency' }).icon, t({ id: 'agency' }).hash], ['담당 기관 안내', 'office', '#/report?section=agency'])
  assert.deepEqual([t({ id: 'benefits' }).label, t({ id: 'benefits' }).icon, t({ id: 'benefits' }).hash], ['혜택·행사 보기', 'gift', '#/alerts?section=benefits'])
})

// ---------- splitLead ----------
test('splitLead', () => {
  assert.deepEqual(splitLead('안녕하세요. 둘째 문장이에요.'), ['안녕하세요. ', '둘째 문장이에요.'])
  assert.deepEqual(splitLead('흘러나오는 중이라 끝이 없'), ['흘러나오는 중이라 끝이 없', ''])
  assert.deepEqual(splitLead('매일 06~23시 운영해요. 요금은 1.5배예요.'), ['매일 06~23시 운영해요. ', '요금은 1.5배예요.'])
  assert.deepEqual(splitLead('요금은 1.5배예요 그리고'), ['요금은 1.5배예요 그리고', ''])
  assert.deepEqual(splitLead('정말요? 네!'), ['정말요? ', '네!'])
  assert.deepEqual(splitLead('끝났어요.'), ['끝났어요.', ''])
  assert.deepEqual(splitLead(''), ['', ''])
  const s = '가나다. 라마바. 사'
  assert.equal(splitLead(s).join(''), s)
})

// ---------- 저장소 ask ----------
const FINAL = doneEv() as Extract<AnswerEvent, { type: 'done' }>
const { type: _t, ...FINAL_BODY } = FINAL

function mkChat(over: { r?: Understood; ans?: AskAnswer | null; stream?: (o: Parameters<typeof streamAnswer>[0]) => ReturnType<typeof streamAnswer> } = {}) {
  const calls = { understand: 0, stream: 0 }
  const c = createChat({
    understand: async () => {
      calls.understand++
      return over.r ?? U('ask')
    },
    answerAsk: async () => over.ans ?? null,
    streamAnswer: (o) => {
      calls.stream++
      return (
        over.stream?.(o) ??
        (async () => {
          o.onOpen?.()
          o.onEvent({ type: 'need', text: '필요' })
          o.onEvent(FINAL)
          return { status: 'done', final: FINAL_BODY } as const
        })()
      )
    },
    answerUrl: 'https://x.test',
  })
  return { ...c, calls }
}

test('ask: 빈 질문·처리 중이면 none', async () => {
  const c = mkChat()
  assert.deepEqual(await c.ask('   ', { from: 'home' }), { kind: 'none' })
  c.useChat.setState({ busy: true })
  assert.deepEqual(await c.ask('질문', { from: 'home' }), { kind: 'none' })
  assert.equal(c.calls.understand, 0)
})

test('ask: home + 엔진 꺼짐 → app 결과, open은 그대로', async () => {
  const c = mkChat({ stream: async () => ({ status: 'off' }) })
  const out = await c.ask('질문', { from: 'home' })
  assert.equal(out.kind, 'app')
  assert.equal(c.useChat.getState().open, false)
  assert.equal(c.useChat.getState().turns.length, 0)
  assert.equal(c.useChat.getState().busy, false)
})

test('ask: home + 엔진 켜짐 → open·턴 done', async () => {
  const c = mkChat()
  const out = await c.ask('질문', { from: 'home' })
  assert.deepEqual(out, { kind: 'chat' })
  const s = c.useChat.getState()
  assert.equal(s.open, true)
  assert.equal(s.busy, false)
  assert.equal(s.turns.length, 1)
  assert.equal(s.turns[0].phase, 'done')
  assert.equal(s.turns[0].text, '최종 답이에요.')
})

test('ask: home에서 이동 의도·키워드 폴백이면 엔진을 부르지 않고 app 결과', async () => {
  const c = mkChat({ r: U('route') })
  assert.equal((await c.ask('길', { from: 'home' })).kind, 'app')
  assert.equal(c.calls.stream, 0)
  const k = mkChat({ r: U('ask', 'keyword', 'off') })
  assert.equal((await k.ask('질문', { from: 'home' })).kind, 'app')
  assert.equal(k.calls.stream, 0)
})

test('ask: chat에서 이동 의도 → app 턴', async () => {
  const c = mkChat({ r: U('route') })
  assert.deepEqual(await c.ask('길 찾아줘', { from: 'chat' }), { kind: 'chat' })
  const s = c.useChat.getState()
  assert.equal(s.turns.length, 1)
  assert.equal(s.turns[0].phase, 'done')
  assert.equal(s.turns[0].app?.r.intent, 'route')
  assert.equal(c.calls.stream, 0)
})

test('ask: chat 엔진 꺼짐이면 그 턴이 app 턴으로 바뀜, direct(칩·다시 묻기)면 분류를 한 번 돌려 app 턴', async () => {
  const c = mkChat({ stream: async () => ({ status: 'off' }) })
  await c.ask('질문', { from: 'chat' })
  assert.equal(c.useChat.getState().turns[0].app?.r.intent, 'ask')
  const d = mkChat({ stream: async () => ({ status: 'off' }) })
  await d.ask('질문', { from: 'chat', direct: true })
  const t = d.useChat.getState().turns[0]
  assert.deepEqual([t.phase, t.fail, t.app?.r.intent], ['done', undefined, 'ask'])
  assert.equal(d.calls.understand, 1) // 막다른 길이던 곳: 엔진이 꺼져도 앱 자료 답으로 넘어간다
  assert.equal(d.useChat.getState().busy, false)
})

test('ask: direct + 엔진 꺼짐 + 분류도 실패하면 그때만 실패 안내, 다시 묻기도 같은 길', async () => {
  const bad = createChat({
    understand: async () => {
      throw new Error('down')
    },
    answerAsk: async () => null,
    streamAnswer: async () => ({ status: 'off' }),
    answerUrl: 'https://x.test',
  })
  await bad.ask('질문', { from: 'chat', direct: true })
  assert.deepEqual([bad.useChat.getState().turns[0].phase, bad.useChat.getState().turns[0].fail], ['failed', 'error'])
  assert.equal(bad.useChat.getState().busy, false)
  // 실패 뒤 「다시 묻기」: 이번엔 분류가 되는 대화라면 앱 자료 답이 나온다
  const c = mkChat({ stream: async () => ({ status: 'off' }) })
  c.useChat.setState({ open: true, turns: [failTurn(newTurn(1, '다시 물을 질문'), 'error')] })
  await c.retryLast()
  const s = c.useChat.getState()
  assert.deepEqual([s.turns.length, s.turns[0].phase, s.turns[0].q], [1, 'done', '다시 물을 질문'])
  assert.ok(s.turns[0].app)
})

test('shownActions: 종류 이름뿐인 길찾기(병원)는 버튼을 만들지 않고, 구체적 장소·도착지 없는 길찾기는 남긴다', () => {
  assert.deepEqual(shownActions([{ id: 'route', to: '병원' }, { id: 'bus' }]), [{ id: 'bus' }])
  assert.deepEqual(shownActions([{ id: 'route', to: '병 원' }]), [])
  assert.deepEqual(shownActions([{ id: 'route', to: '전남대병원' }, { id: 'route' }]), [{ id: 'route', to: '전남대병원' }, { id: 'route' }])
  assert.deepEqual(shownActions([{ id: 'call', phone: '1668-2222' }]), [{ id: 'call', phone: '1668-2222' }])
})

test('leaveChat: 대화를 닫고 시트를 초기화한 뒤 이동한다(이동 전에 닫는다)', () => {
  const log: string[] = []
  leaveChat('#/report?section=agency', (h) => log.push('go ' + h), () => log.push('close'), () => log.push('reset'))
  assert.deepEqual(log, ['close', 'reset', 'go #/report?section=agency'])
  // 실제 저장소: 열려 있던 대화가 닫히고 기록이 비워진다
  const c = mkChat()
  c.useChat.setState({ open: true, turns: [newTurn(1, '질문')] })
  leaveChat('#/x', () => {}, c.closeChat)
  assert.deepEqual([c.useChat.getState().open, c.useChat.getState().turns.length], [false, 0])
})

test('ask: fail limit → home이면 열고 failed 턴', async () => {
  const c = mkChat({ stream: async () => ({ status: 'fail', reason: 'limit' }) })
  assert.deepEqual(await c.ask('질문', { from: 'home' }), { kind: 'chat' })
  const s = c.useChat.getState()
  assert.equal(s.open, true)
  assert.equal(s.turns[0].phase, 'failed')
  assert.equal(s.turns[0].fail, 'limit')
  assert.equal(s.busy, false)
})

test('ask: 대화 중 두 번째 질문에 history가 실린다', async () => {
  const seen: unknown[] = []
  const c = mkChat({
    stream: async (o) => {
      seen.push(o.history)
      o.onOpen?.()
      o.onEvent(FINAL)
      return { status: 'done', final: FINAL_BODY }
    },
  })
  await c.ask('하나', { from: 'home' })
  await c.ask('둘', { from: 'chat' })
  assert.deepEqual(seen, [[], [{ q: '하나', a: '최종 답이에요.' }]])
  assert.equal(c.useChat.getState().turns.length, 2)
})

test('ask: newChat 뒤 늦게 온 조각은 새 대화에 섞이지 않는다', async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  const c = mkChat({
    stream: async (o) => {
      o.onOpen?.()
      await gate
      o.onEvent({ type: 'delta', text: '늦은 글' })
      o.onEvent(FINAL)
      return { status: 'done', final: FINAL_BODY }
    },
  })
  const p = c.ask('옛 질문', { from: 'home' })
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(c.useChat.getState().turns.length, 1)
  c.newChat()
  assert.deepEqual([c.useChat.getState().turns.length, c.useChat.getState().busy, c.useChat.getState().open], [0, false, true])
  const p2 = c.ask('새 질문', { from: 'chat', direct: true }) // 이미 stream 가짜가 gate를 기다림
  release()
  assert.deepEqual(await p, { kind: 'none' })
  await p2
  const turns = c.useChat.getState().turns
  assert.deepEqual(turns.map((t) => t.q), ['새 질문'])
  assert.equal(c.useChat.getState().busy, false)
  c.closeChat()
  assert.deepEqual([c.useChat.getState().open, c.useChat.getState().turns.length], [false, 0])
})

test('retryLast: 실패한 마지막 턴을 지우고 같은 질문을 엔진으로 다시', async () => {
  let n = 0
  const c = mkChat({
    stream: async (o) => {
      if (n++ === 0) {
        o.onOpen?.()
        return { status: 'fail', reason: 'timeout' }
      }
      o.onOpen?.()
      o.onEvent(FINAL)
      return { status: 'done', final: FINAL_BODY }
    },
  })
  await c.ask('질문', { from: 'home' })
  assert.equal(c.useChat.getState().turns[0].phase, 'failed')
  await c.retryLast()
  const s = c.useChat.getState()
  assert.equal(s.turns.length, 1)
  assert.equal(s.turns[0].phase, 'done')
  assert.equal(c.calls.understand, 1) // 다시 할 때는 분류를 건너뜀
  assert.deepEqual(await c.retryLast(), { kind: 'none' }) // 마지막이 failed가 아니면 아무 일 없음
})

// ---------- 12/3 높음 수정: 분류 실패 화면(다-15) ----------
const found = (topic: AskAnswer['topic']): AskAnswer => ({ topic, cards: [], total: 1, go: [], found: true })
const notFound: AskAnswer = { topic: undefined, cards: [], total: 0, go: [], found: false }
test('classifyFailure: 망·시간 초과·오류·한도로 키워드에 넘어갔고 앱 자료도 못 찾았을 때만 그 까닭', () => {
  for (const reason of ['offline', 'timeout', 'error', 'limit'] as const) {
    assert.equal(classifyFailure(U('unknown', 'keyword', reason), null), reason)
    assert.equal(classifyFailure(U('ask', 'keyword', reason), notFound), reason)
    assert.equal(classifyFailure(U('ask', 'keyword', reason), found('toilet')), null) // 앱 자료를 찾았으면 그 답
    assert.equal(classifyFailure(U('route', 'keyword', reason), null), null) // 옮겨 갈 화면을 찾았으면 그대로
  }
  assert.equal(classifyFailure(U('unknown', 'keyword', 'off'), null), null) // AI를 끈 건 실패가 아님
  assert.equal(classifyFailure(U('unknown', 'keyword', 'blocked'), null), null)
  assert.equal(classifyFailure(U('unknown'), null), null)
})
test('ask: chat에서 분류가 실패하고(지연·오류·429·망 끊김) 앱 자료도 없으면 실패 안내 턴, 다시 묻기는 분류 없이 엔진으로', async () => {
  for (const reason of ['timeout', 'error', 'limit', 'offline'] as const) {
    const c = mkChat({ r: U('unknown', 'keyword', reason) })
    assert.deepEqual(await c.ask('주민등록등본 무료로 떼는 법', { from: 'chat' }), { kind: 'chat' })
    const t = c.useChat.getState().turns[0]
    assert.deepEqual([t.phase, t.fail, t.app], ['failed', reason, undefined], reason)
    assert.equal(c.calls.stream, 0)
    assert.equal(c.useChat.getState().busy, false)
    await c.retryLast()
    const s = c.useChat.getState()
    assert.deepEqual([s.turns.length, s.turns[0].phase, s.turns[0].q], [1, 'done', '주민등록등본 무료로 떼는 법'], reason)
    assert.deepEqual([c.calls.understand, c.calls.stream], [1, 1], reason)
  }
})
test('ask: 분류가 실패해도 키워드로 앱 자료를 찾았으면 앱 답 턴 그대로', async () => {
  const c = mkChat({ r: U('ask', 'keyword', 'timeout', 'toilet'), ans: found('toilet') })
  await c.ask('화장실 어디', { from: 'chat' })
  const t = c.useChat.getState().turns[0]
  assert.deepEqual([t.phase, t.fail, !!t.app], ['done', undefined, true])
})
test('ask: direct + 엔진 꺼짐에서 다시 분류했는데 실패면 실패 안내(그 까닭)', async () => {
  const c = mkChat({ r: U('unknown', 'keyword', 'limit'), stream: async () => ({ status: 'off' }) })
  await c.ask('질문', { from: 'chat', direct: true })
  const t = c.useChat.getState().turns[0]
  assert.deepEqual([t.phase, t.fail], ['failed', 'limit'])
})

// ---------- 홈 검색창에서 대화 화면 열기 ----------
test('shouldOpenHomeChat: AI가 켜져 있고 엔진이 꺼진 게 아니면 연다(모름도 연다)', async () => {
  const { shouldOpenHomeChat } = await import('../src/lib/aiSearch/chat.ts')
  assert.equal(shouldOpenHomeChat({ aiOn: true, engine: 'on' }), true)
  assert.equal(shouldOpenHomeChat({ aiOn: true, engine: 'unknown' }), true)
  assert.equal(shouldOpenHomeChat({ aiOn: true, engine: 'off' }), false)
  assert.equal(shouldOpenHomeChat({ aiOn: false, engine: 'on' }), false)
})

test('openChat: 빈 대화 화면을 연다. 이미 열려 있으면 기록을 건드리지 않고, 닫으면 비운다', async () => {
  const c = mkChat()
  c.openChat()
  assert.deepEqual([c.useChat.getState().open, c.useChat.getState().turns.length], [true, 0])
  // 대화 화면에서 앱 기능 질문(분류가 route 등)을 치면 대화 안 앱 카드로 나온다
  const app = mkChat({ r: U('route') })
  app.openChat()
  assert.deepEqual(await app.ask('북구청 가는 길', { from: 'chat' }), { kind: 'chat' })
  const t = app.useChat.getState().turns
  assert.deepEqual([t.length, t[0].phase, !!t[0].app], [1, 'done', true])
  assert.equal(app.calls.stream, 0)
  app.openChat()
  assert.equal(app.useChat.getState().turns.length, 1)
  app.closeChat()
  assert.deepEqual([app.useChat.getState().open, app.useChat.getState().turns.length], [false, 0])
})

test('chatFocusTarget: 휴대폰에서 눌러 열면 제목, 글을 치다 열렸거나 마우스 기기면 입력칸', async () => {
  const { chatFocusTarget } = await import('../src/lib/aiSearch/chat.ts')
  assert.equal(chatFocusTarget({ typing: false, coarse: true }), 'title')
  assert.equal(chatFocusTarget({ typing: true, coarse: true }), 'input')
  assert.equal(chatFocusTarget({ typing: false, coarse: false }), 'input')
})

// ---------- 카드 앞 AI 한마디(lead)·앞 대화 이어받기 ----------
type LeadFn = NonNullable<Parameters<typeof createChat>[0]['lead']>
function leadChat(over: { lead?: LeadFn; r?: Understood; ans?: AskAnswer | null; aiOn?: boolean; leadMs?: number; seen?: { ctx: (string | undefined)[] } } = {}) {
  const calls = { lead: 0, engine: 0, bodies: [] as { question: string; history: unknown; kind: string; cards: number }[] }
  const seen = over.seen ?? { ctx: [] }
  const ans: AskAnswer = over.ans === undefined ? { topic: 'toilet', cards: [{ id: 'a', title: '북구청 화장실', answer: '1층에 있어요', meta: '약 240m', source: '북구', lat: 35.1, lng: 126.9 }], total: 1, go: [], found: true } : (over.ans as AskAnswer)
  const c = createChat({
    understand: async (_t, ctx) => {
      seen.ctx.push(ctx)
      return over.r ?? U('ask', 'ai', undefined, 'toilet')
    },
    answerAsk: async () => ans,
    streamAnswer: async () => {
      calls.engine++
      return { status: 'off' }
    },
    answerUrl: 'https://x.test',
    now: () => 1234,
    aiOn: () => over.aiOn ?? true,
    leadMs: over.leadMs,
    lead: over.lead ?? (async (o) => {
      calls.lead++
      calls.bodies.push({ question: o.question, history: o.history, kind: o.input.kind, cards: o.input.cards.length })
      return '가까운 곳이 하나 있어요.'
    }),
  })
  return { ...c, calls, seen }
}

test('ask(chat): 한마디가 오면 앱 카드 턴에 lead가 붙는다', async () => {
  const c = leadChat()
  await c.ask('북구청 근처 장애인 화장실', { from: 'chat' })
  const t = c.useChat.getState().turns[0]
  assert.deepEqual([t.phase, t.lead, !!t.app], ['done', { text: '가까운 곳이 하나 있어요.', at: 1234 }, true])
  assert.deepEqual(c.calls.bodies[0], { question: '북구청 근처 장애인 화장실', history: [], kind: '장애인화장실', cards: 1 })
  assert.equal(c.useChat.getState().busy, false)
})

test('ask(chat): 기다리는 동안은 회색 대기(working)·busy, 끝나면 풀린다', async () => {
  let release: (v: string | null) => void = () => {}
  const c = leadChat({ lead: () => new Promise((r) => (release = r)) })
  const p = c.ask('북구청 근처 장애인 화장실', { from: 'chat' })
  await new Promise((r) => setTimeout(r, 5))
  const mid = c.useChat.getState()
  assert.deepEqual([mid.busy, mid.turns[0].phase, mid.turns[0].app], [true, 'working', undefined])
  release('여기예요.')
  await p
  assert.equal(c.useChat.getState().turns[0].lead?.text, '여기예요.')
})

test('ask(chat): lead가 null·던짐·시간 초과면 카드만', async () => {
  for (const [lead, ms] of [[async () => null, undefined], [async () => { throw new Error('x') }, undefined], [() => new Promise<string>((r) => setTimeout(() => r('늦은 글이에요.'), 200)), 30]] as [LeadFn, number | undefined][]) {
    const c = leadChat({ lead, leadMs: ms })
    await c.ask('북구청 근처 장애인 화장실', { from: 'chat' })
    const t = c.useChat.getState().turns[0]
    assert.deepEqual([t.phase, t.lead, !!t.app], ['done', undefined, true])
    assert.equal(c.useChat.getState().busy, false)
  }
})

test('ask: 응급·home·aiOn false·키워드·못 찾음이면 lead를 부르지 않는다', async () => {
  const a = leadChat()
  await a.ask('가슴이 너무 아파요', { from: 'chat' })
  assert.equal(a.calls.lead, 0)
  assert.equal(a.useChat.getState().turns[0].lead, undefined)
  const b = leadChat()
  const out = await b.ask('북구청 근처 장애인 화장실', { from: 'home' })
  assert.equal(out.kind, 'app')
  assert.equal(b.calls.lead, 0)
  const d = leadChat({ aiOn: false })
  await d.ask('북구청 근처 장애인 화장실', { from: 'chat' })
  assert.equal(d.calls.lead, 0)
  assert.ok(d.useChat.getState().turns[0].app)
  const e = leadChat({ r: { ...U('route'), source: 'keyword' }, ans: null })
  await e.ask('북구청 가는 길', { from: 'chat' })
  assert.equal(e.calls.lead, 0)
  const f = leadChat({ ans: { topic: 'toilet', cards: [], total: 0, go: [], found: false }, r: U('ask', 'ai', undefined, 'toilet') })
  await f.ask('이상한 걸 찾아요', { from: 'chat' })
  assert.equal(f.calls.lead, 0)
})

test('ask(chat): 이동 의도(길찾기)에도 한마디, 두 번째 질문엔 앞 대화(context)를 분류에 넘긴다', async () => {
  const c = leadChat({ r: U('route'), ans: null })
  await c.ask('북구청 가는 길', { from: 'chat' })
  assert.equal(c.calls.bodies[0].kind, '바로 가기')
  assert.equal(c.seen.ctx[0], undefined) // 첫 질문은 앞 대화 없음
  await c.ask('거기까지 버스로는?', { from: 'chat' })
  assert.match(c.seen.ctx[1]!, /^앞 질문: 북구청 가는 길 \/ 앞 답: /)
  assert.ok(c.seen.ctx[1]!.length <= 160)
  assert.deepEqual((c.calls.bodies[1].history as { q: string }[]).map((h) => h.q), ['북구청 가는 길']) // 앱 차례도 history에
  const h = leadChat({ r: U('route'), ans: null })
  await h.ask('북구청 가는 길', { from: 'home' })
  assert.equal(h.seen.ctx[0], undefined)
})

test('ask(chat): lead를 기다리는 중 newChat하면 새 대화에 섞이지 않는다', async () => {
  let release: (v: string | null) => void = () => {}
  let sig: AbortSignal | undefined
  const c = leadChat({ lead: (o) => { sig = o.signal; return new Promise((r) => (release = r)) } })
  const p = c.ask('북구청 근처 장애인 화장실', { from: 'chat' })
  await new Promise((r) => setTimeout(r, 5))
  c.newChat()
  assert.equal(sig?.aborted, true)
  release('늦게 온 글이에요.')
  const out = await p
  assert.equal(out.kind, 'none')
  const s = c.useChat.getState()
  assert.deepEqual([s.turns.length, s.busy], [0, false])
})
