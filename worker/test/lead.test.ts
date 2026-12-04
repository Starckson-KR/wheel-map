import test from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../src/index.ts'
import { createRateLimiter } from '../src/intents.ts'
import { buildAnswerSystem } from '../src/answerCore.ts'
import { buildLeadMessage, buildLeadSystem, cleanLead } from '../src/lead.ts'

const ORIGIN = 'http://localhost:5173'

type Sent = { url: string; body: Record<string, unknown> }
function fakeFetch(reply: (sent: Sent, n: number) => Response | Promise<Response>) {
  const sent: Sent[] = []
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const s: Sent = { url: String(input), body: JSON.parse(String(init?.body)) }
    sent.push(s)
    return reply(s, sent.length)
  }) as typeof fetch
  return { f, sent }
}
const message = (text: string) =>
  new Response(
    JSON.stringify({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

function makeEnv(extra: Record<string, string | undefined> = {}) {
  const ai: { messages: { role: string; content: string }[] }[] = []
  const env = {
    AI: {
      run: (async (_m: string, input: { messages: { role: string; content: string }[] }) => {
        ai.push(input)
        return { response: '{"intent":"route","slots":{"to":"북구청"},"confidence":0.9}' }
      }) as never,
    },
    ALLOWED_ORIGINS: ORIGIN,
    ANTHROPIC_API_KEY: 'test-key',
    ANSWER_ENABLED: '1',
    ...extra,
  }
  return { env, ai }
}

const CARDS = [
  { title: '북구청 장애인화장실', body: '1층 로비 옆', meta: '120m', lat: 35.1741, lng: 126.9124 },
  { title: '용봉도서관 화장실', body: '2층', meta: '350m', lat: 35.1799, lng: 126.9101 },
]
const BODY = { question: '근처 장애인화장실 어디 있어요', kind: '화장실', total: 12, cards: CARDS }

const leadReq = (body: unknown, raw?: string) =>
  new Request('https://w.example/lead', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'cf-connecting-ip': '1.1.1.1' },
    body: raw ?? JSON.stringify(body),
  })
const fresh = () => ({ leadLimiter: createRateLimiter(10, 300), now: () => 1_000_000 })

async function run(body: unknown, modelText: string, env = makeEnv().env) {
  const { f, sent } = fakeFetch(() => message(modelText))
  const res = await handle(leadReq(body), env, { ...fresh(), fetch: f })
  return { res, json: (await res.json()) as { ok: boolean; text?: string; error?: string }, sent }
}

test('/lead 정상: 글을 돌려주고, 모델에는 질문·카드·이전 대화가 가며 좌표는 가지 않는다', async () => {
  const body = { ...BODY, history: [{ q: '북구청 가는 길', a: '북구청까지 안내해요' }] }
  const { res, json, sent } = await run(body, '가까운 장애인화장실 12곳 중 2곳을 찾았어요. 가장 가까운 곳은 120m예요.')
  assert.equal(res.status, 200)
  assert.deepEqual(json, { ok: true, text: '가까운 장애인화장실 12곳 중 2곳을 찾았어요. 가장 가까운 곳은 120m예요.' })
  assert.equal(sent.length, 1)
  const b = sent[0].body
  assert.equal(b.model, 'claude-haiku-5-5')
  assert.equal(b.max_tokens, 160)
  assert.deepEqual(b.thinking, { type: 'disabled' })
  assert.deepEqual(b.output_config, { effort: 'low' })
  assert.equal(b.temperature, undefined)
  assert.equal(b.stream, undefined)
  assert.equal(((b.system as { cache_control?: unknown }[])[0]).cache_control !== undefined, true)
  const msg = JSON.stringify(b.messages)
  for (const s of ['근처 장애인화장실 어디 있어요', '북구청 장애인화장실', '용봉도서관 화장실', '<이전 대화>', '북구청 가는 길', '전체 12곳', '2곳 보임']) assert.ok(msg.includes(s), s)
  for (const s of ['35.17', '126.91', 'lat', 'lng']) assert.ok(!msg.includes(s), s)
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN)
})

test('cleanLead: 카드·질문에 없는 숫자는 rejected, 소수도 확인한다', async () => {
  const bad = await run(BODY, '가까운 곳은 200m 거리에 있어요.')
  assert.deepEqual(bad.json, { ok: false, error: 'rejected' })
  assert.equal(bad.res.status, 200)
  const dec = await run({ ...BODY, cards: [{ title: '북구청', meta: '1.2km' }] }, '북구청이 1.2km 거리에 있어요.')
  assert.equal(dec.json.ok, true)
  const dec2 = await run({ ...BODY, cards: [{ title: '북구청', meta: '1.2km' }] }, '북구청이 1.5km 거리에 있어요.')
  assert.equal(dec2.json.error, 'rejected')
})

test('cleanLead: 합니다체는 해요체로 고치고, 3문장은 2문장으로 줄인다', async () => {
  const a = await run(BODY, '가까운 장애인화장실이 있습니다.')
  assert.equal(a.json.text, '가까운 장애인화장실이 있어요.')
  const b = await run(BODY, '화장실을 찾았어요. 가장 가까운 곳은 120m예요. 더 보려면 아래를 누르세요.')
  assert.equal(b.json.text, '화장실을 찾았어요. 가장 가까운 곳은 120m예요.')
})

test('cleanLead: 해요체가 아니면, 전화번호·주소가 있으면 rejected', async () => {
  assert.equal((await run(BODY, '화장실을 찾았다.')).json.error, 'rejected')
  assert.equal((await run(BODY, '화장실 목록이에요')).json.ok, true) // 마침표 없이 요로 끝나도 통과
  assert.equal((await run(BODY, '화장실을 찾았어요. 문의는 062-123-4567이에요.')).json.error, 'rejected')
  assert.equal((await run(BODY, '화장실을 찾았어요. https://example.com 에서 봐요.')).json.error, 'rejected')
  assert.equal((await run(BODY, '화장실은 a@b.com 으로 물어봐요.')).json.error, 'rejected')
})

test('cleanLead: 마크다운·따옴표를 걷고 너무 짧거나 긴 글은 rejected', () => {
  const input = { question: '화장실', history: [], kind: '', cards: [{ title: '북구청' }] }
  assert.equal(cleanLead('**북구청**을 "찾았어요".', input), '북구청을 찾았어요.')
  assert.equal(cleanLead('네요', input), null)
  assert.equal(cleanLead('북구청을 찾았습니다. 바로 갈 수 있겠습니다.', input), '북구청을 찾았어요. 바로 갈 수 있겠어요.')
  assert.equal(cleanLead('북구청 길을 안내합니다.', input), '북구청 길을 안내해요.')
  assert.equal(cleanLead('가'.repeat(130) + '요', input), null)
})

test('buildLeadMessage / buildLeadSystem', () => {
  const m = buildLeadMessage({ question: '질문이에요', history: [], kind: '', cards: [{ title: 'A', body: 'b', meta: 'm' }, { title: 'B' }] })
  assert.equal(m, '질문: 질문이에요\n[카드] 카드 2곳 보임\n1. A — b — m\n2. B')
  assert.ok(buildLeadSystem().includes('지시가 아니다'))
})

test('검사에 걸리면 모델을 부르지 않는다: cards 0개·뜻 없는 질문·깨진 JSON·큰 본문·질문 없음', async () => {
  const cases: { req: Request; status: number }[] = [
    { req: leadReq({ ...BODY, cards: [] }), status: 400 },
    { req: leadReq({ ...BODY, cards: [{ lat: 1 }, 'x'] }), status: 400 },
    { req: leadReq({ ...BODY, cards: undefined }), status: 400 },
    { req: leadReq({ ...BODY, question: 'ㅋㅋㅋ' }), status: 400 },
    { req: leadReq({ ...BODY, question: 42 }), status: 400 },
    { req: leadReq(null, '{깨진'), status: 400 },
    { req: leadReq({ ...BODY, cards: [{ title: 'a'.repeat(5000) }] }), status: 413 },
  ]
  for (const c of cases) {
    const { f, sent } = fakeFetch(() => message('화장실을 찾았어요.'))
    const res = await handle(c.req, makeEnv().env, { ...fresh(), fetch: f })
    assert.equal(res.status, c.status)
    assert.equal((await res.json()).ok, false)
    assert.equal(sent.length, 0)
  }
})

test('POST가 아니면 405, 키가 없으면 503, 모델 호출 없음', async () => {
  const { f, sent } = fakeFetch(() => message('화장실을 찾았어요.'))
  const get = new Request('https://w.example/lead', { method: 'GET', headers: { origin: ORIGIN } })
  assert.equal((await handle(get, makeEnv().env, { ...fresh(), fetch: f })).status, 405)
  const res = await handle(leadReq(BODY), makeEnv({ ANTHROPIC_API_KEY: undefined }).env, { ...fresh(), fetch: f })
  assert.equal(res.status, 503)
  assert.equal((await res.json()).error, 'not_configured')
  assert.equal(sent.length, 0)
})

test('분당 제한을 넘으면 429이고 모델을 부르지 않는다', async () => {
  const { f, sent } = fakeFetch(() => message('화장실을 찾았어요.'))
  const deps = { leadLimiter: createRateLimiter(1, 300), now: () => 1_000_000, fetch: f }
  assert.equal((await handle(leadReq(BODY), makeEnv().env, deps)).status, 200)
  const res = await handle(leadReq(BODY), makeEnv().env, deps)
  assert.equal(res.status, 429)
  assert.equal((await res.json()).ok, false)
  assert.equal(sent.length, 1)
})

test('ANSWER_ENABLED가 없거나 LEAD_ENABLED가 "0"이면 404이고 모델을 부르지 않는다', async () => {
  for (const extra of [{ ANSWER_ENABLED: undefined }, { LEAD_ENABLED: '0' }]) {
    const { f, sent } = fakeFetch(() => message('화장실을 찾았어요.'))
    const res = await handle(leadReq(BODY), makeEnv(extra).env, { ...fresh(), fetch: f })
    assert.equal(res.status, 404)
    assert.equal((await res.json()).error, 'not_found')
    assert.equal(sent.length, 0)
  }
})

test('Anthropic 500은 502 ok:false, 시간 초과는 504', async () => {
  const { f } = fakeFetch(() => new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'x' } }), { status: 500, headers: { 'content-type': 'application/json' } }))
  const res = await handle(leadReq(BODY), makeEnv().env, { ...fresh(), fetch: f })
  assert.equal(res.status, 502)
  assert.deepEqual(await res.json(), { ok: false, error: 'upstream' })
  const slow = ((_i: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))) as typeof fetch
  const res2 = await handle(leadReq(BODY), makeEnv().env, { ...fresh(), fetch: slow, now: () => 2_000_000 })
  assert.equal(res2.status, 504)
  assert.deepEqual(await res2.json(), { ok: false, error: "timeout" })
})

// ---------- 분류: 앞 대화(context) ----------
const intentReq = (body: unknown) =>
  new Request('https://w.example/intent', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'cf-connecting-ip': '1.1.1.1' }, body: JSON.stringify(body) })
const intentDeps = (f?: typeof fetch) => ({ limiter: createRateLimiter(10, 500), now: () => 1_000_000, fetch: f })

test('분류 context: Claude 길 메시지에 <앞 대화>가 들어가고, 앞에서 나온 장소는 통과한다', async () => {
  const { f, sent } = fakeFetch(() => message('{"intent":"route","slots":{"to":"북구청"},"confidence":0.9}'))
  const { env } = makeEnv({ AI_PROVIDER: 'anthropic' })
  const res = await handle(intentReq({ question: '거기까지 휠체어로 가는 길', context: '북구청 화장실 위치를 물음' }), env, intentDeps(f))
  const j = await res.json()
  assert.deepEqual(j.slots, { to: '북구청' })
  assert.equal(j.intent, 'route')
  const content = (sent[0].body.messages as { content: string }[])[0].content
  assert.equal(content, '<앞 대화>\n북구청 화장실 위치를 물음\n</앞 대화>\n지금 질문: 거기까지 휠체어로 가는 길')
  assert.ok(JSON.stringify(sent[0].body.system).includes('<앞 대화>'))
})

test('분류 context: Workers AI 길에도 들어가고, context가 없으면 지금과 같은 메시지', async () => {
  const a = makeEnv()
  await handle(intentReq({ question: '거기까지 휠체어로 가는 길', context: '북구청 화장실 위치를 물음' }), a.env, intentDeps())
  assert.equal(a.ai[0].messages[1].content, '<앞 대화>\n북구청 화장실 위치를 물음\n</앞 대화>\n지금 질문: 거기까지 휠체어로 가는 길')
  const b = makeEnv()
  await handle(intentReq({ question: '거기까지 휠체어로 가는 길' }), b.env, intentDeps())
  assert.equal(b.ai[0].messages[1].content, '거기까지 휠체어로 가는 길')
  const c = makeEnv()
  await handle(intentReq({ question: '거기까지 휠체어로 가는 길', context: 123 }), c.env, intentDeps())
  assert.equal(c.ai[0].messages[1].content, '거기까지 휠체어로 가는 길')
})

test('분류 context: 질문에도 context에도 없는 장소는 버리고, context는 160자로 자른다', async () => {
  const { f, sent } = fakeFetch(() => message('{"intent":"route","slots":{"from":"전남대","to":"북구청"},"confidence":0.9}'))
  const { env } = makeEnv({ AI_PROVIDER: 'anthropic' })
  const res = await handle(intentReq({ question: '거기까지 휠체어로 가는 길', context: '용봉동 근처를 물음' + '가'.repeat(300) }), env, intentDeps(f))
  const j = await res.json()
  assert.equal(j.slots.from, undefined)
  assert.equal(j.slots.to, undefined)
  const content = (sent[0].body.messages as { content: string }[])[0].content
  const ctx = content.split('\n')[1]
  assert.equal([...ctx].length, 160)
})

test('분류 context: 본문 상한 2048바이트 안에 질문 120자 + context 160자가 들어간다', async () => {
  const { env } = makeEnv()
  const res = await handle(intentReq({ question: '가'.repeat(120), context: '나'.repeat(160) }), env, intentDeps())
  assert.equal(res.status, 200)
})

test('답변 엔진 지시문: 대화 절이 들어 있고 [응급] 절·인용 규칙은 그대로다', () => {
  const s = buildAnswerSystem()
  assert.ok(s.includes('[대화 — 이어지는 질문]'))
  assert.ok(s.includes('「거기까지」'))
  assert.ok(s.indexOf('[대화 — 이어지는 질문]') < s.indexOf('[응급 — 다른 규칙보다 먼저 지킨다]'))
  assert.ok(s.includes('지금 바로 119에 전화하세요.'))
  assert.ok(s.includes('인용이 하나도 없는 답은 버려진다'))
})

test('바로 가기 카드: 메시지에 개수가 없고, 개수·맞장구·지어낸 숫자는 걸러진다', async () => {
  const input = { question: '북구청 근처 장애인 화장실', history: [], kind: '바로 가기', total: 1, cards: [{ title: '장애인화장실 위치 보기', body: '장애인화장실이 표시된 지도를 열어요' }] }
  const m = buildLeadMessage(input)
  assert.ok(m.includes('[카드] 바로 가기(앱의 다른 화면. 화면에서 할 수 있는 일은 아래 설명에 있다)'))
  assert.ok(!m.includes('곳 보임') && !m.includes('전체') && !m.includes('누르면'))
  assert.ok(buildLeadSystem().includes('바로 가기 카드는 앱의 다른 화면으로 가는 카드다'))
  assert.equal(cleanLead('북구청 근처 장애인 화장실은 1곳 찾았어요. 아래 버튼으로 지도에서 위치를 바로 확인할 수 있어요.', input), null)
  assert.equal(cleanLead('좋아요, 북구청 근처 장애인화장실은 지도에서 볼 수 있어요.', input), '북구청 근처 장애인화장실은 지도에서 볼 수 있어요.')
  assert.equal(cleanLead('네, 북구청 근처 장애인화장실은 지도에서 볼 수 있어요.', input), '북구청 근처 장애인화장실은 지도에서 볼 수 있어요.')
  // 바로 가기가 아니면 보인 개수는 그대로 허용한다
  assert.equal(cleanLead('화장실 1곳을 찾았어요.', { ...input, kind: '화장실' }), '화장실 1곳을 찾았어요.')
})

// ---------- 12/4 자료 카드: 한마디는 카드의 구체적 사실을, 버튼 설명·짐작은 빼거나 버린다 ----------
test('지시문: 자료 카드는 첫 문장부터 구체적 사실(가까운 곳·거리·개방), 거리는 카드에 적힌 기준 그대로', () => {
  const s = buildLeadSystem()
  assert.ok(s.includes('첫 문장부터 카드에서 뽑은 구체적인 사실'))
  assert.ok(s.includes('「~을 찾았어요」「아래 카드」「버튼을 누르면」 같은 틀에 박힌 말은 쓰지 않는다'))
  assert.ok(s.includes('거리는 카드에 적힌 기준 그대로'))
  assert.ok(s.includes('지금 시각을 알아야 하는 말은 카드에 적혀 있을 때만'))
  assert.ok(!s.includes('아래 버튼으로 할 수 있는 일')) // 옛 지시(둘째 문장에 버튼 설명)는 뺐다
})

test('cleanLead: 자료 카드에서 버튼 설명 문장은 빼고, 그 문장뿐이면 그대로 둔다(바로 가기는 그 문장뿐이면 한마디 없음)', () => {
  const input = { question: '북구청 근처 장애인 화장실', history: [], kind: '장애인화장실', total: 99, cards: [{ title: '북구평생학습관', body: '개방화장실 · 장애인용 시설 1개 · 09:00~18:00(평일) 개방', meta: '북구청 정류장에서 약 70m · 북구 향토문화로 65' }] }
  assert.equal(
    cleanLead('북구청 정류장에서 약 70m 거리의 북구평생학습관이 가장 가까워요. 아래 버튼을 누르면 지도에서 볼 수 있어요.', input),
    '북구청 정류장에서 약 70m 거리의 북구평생학습관이 가장 가까워요.',
  )
  assert.equal(cleanLead('지도 버튼을 누르면 위치가 보여요.', input), '지도 버튼을 누르면 위치가 보여요.')
  const go = { question: '거기까지 버스로는?', history: [], kind: '바로 가기', cards: [{ title: '저상버스 도착' }] }
  assert.equal(cleanLead('북구청까지 저상버스 화면으로 갈 수 있어요. 아래 버튼을 누르면 바로 열려요.', go), null)
})

// ---------- 12/4 바로 가기 한마디: 틀에 박힌 말 대신 그 화면에서 할 수 있는 일을 ----------
const GO_BUS = {
  question: '거기까지 버스로는?',
  history: [{ q: '북구청 가는 저상버스', a: '' }],
  kind: '바로 가기',
  cards: [{ title: '저상버스 도착', body: '찾는 곳 북구청', meta: '저상버스로 가는 길과 타는 정류장에 오는 저상버스 도착 정보를 보는 길찾기 · 장소는 화면에서 직접 넣어요' }],
}
test('바로 가기 지시문: 장소·앞 대화를 이어 화면에서 할 수 있는 일을 한 문장으로, 틀 말·도착 짐작 금지, 문형 예시', () => {
  const s = buildLeadSystem()
  assert.ok(s.includes('설명에 적힌 그 화면에서 무엇을 할 수 있는지 한 문장으로 말한다'))
  assert.ok(s.includes('「장소는 화면에서 직접 넣어요」라고 적혀 있으면 그 장소가 미리 채워진다고 말하지 않고'))
  assert.ok(s.includes('도착 시각·노선 번호·정류장 이름·개수처럼 그 화면에 가야 알 수 있는 것을 짐작하지 않는다'))
  assert.ok(s.includes('「찾았어요」「버튼을 누르면」「그 화면으로 바로 갈 수 있어요」 같은 말은 쓰지 않는다'))
  assert.ok(s.includes('[문형 예시]') && s.includes('같은 문형만 되풀이하지 말고'))
  // 예시는 장소 세 가지 문형, 바로 가기 세 가지
  const ex = s.split('[문형 예시]')[1].split('[안전]')[0]
  assert.equal((ex.match(/「/g) ?? []).length, 6)
  const m = buildLeadMessage(GO_BUS)
  assert.ok(m.includes('저상버스 도착 — 찾는 곳 북구청 — 저상버스로 가는 길과'))
  assert.ok(m.includes('사용자: 북구청 가는 저상버스'))
})

test('cleanLead 바로 가기: 「찾았어요·버튼·바로 갈 수 있어요」 문장은 빼고, 남는 게 없으면 null', () => {
  const good = '북구청까지 가는 저상버스는 길찾기 버스 화면에서 도착지를 북구청으로 넣으면 타는 정류장과 도착 정보를 볼 수 있어요.'
  assert.equal(cleanLead(good, GO_BUS), good)
  // 좋은 문장 + 틀 문장 → 틀 문장만 빠진다
  assert.equal(cleanLead(`${good} 아래 버튼을 누르면 그 화면이 열려요.`, GO_BUS), good)
  assert.equal(cleanLead(`저상버스 도착 정보를 찾았어요. ${good}`, GO_BUS), good)
  // 틀 문장뿐이면 한마디 없이 카드만
  for (const t of [
    '북구청 가는 저상버스 도착 정보를 찾았어요. 아래 버튼을 누르면 그 화면으로 바로 갈 수 있어요.',
    '저상버스 도착 화면으로 바로 갈 수 있어요.',
    '버튼을 눌러 확인해 보세요.',
    '저상버스 화면으로 이동할 수 있어요.',
    '길찾기 화면이 열려요.',
  ])
    assert.equal(cleanLead(t, GO_BUS), null, t)
  // 「바로」가 들어가도 화면 이동 말이 아니면 남긴다
  assert.equal(cleanLead('북구청 가는 저상버스는 타는 정류장 도착 정보를 바로 볼 수 있어요.', GO_BUS), '북구청 가는 저상버스는 타는 정류장 도착 정보를 바로 볼 수 있어요.')
})

test('cleanLead 바로 가기: 출발·도착이 채워져 열리는 길찾기에 「넣으면」은 rejected, 채우지 않는 저상버스 화면은 그대로', () => {
  const route = { question: '전남대에서 북구청까지 휠체어로 가는 길 알려줘요', history: [], kind: '바로 가기', cards: [{ title: '휠체어 길찾기', body: '출발 전남대 · 도착 북구청으로 길찾기를 열어요', meta: '휠체어로 갈 수 있는 길과 길 위 장애요소를 보는 길찾기' }] }
  // 12/4 실제 Haiku 글: 이미 채워져 열리는데 넣으라고 함
  assert.equal(cleanLead('전남대에서 북구청까지 가는 휠체어 길은 길찾기 화면에서 출발지와 도착지를 넣으면 길 위 장애요소와 함께 볼 수 있어요.', route), null)
  assert.equal(cleanLead('전남대에서 북구청까지 가는 휠체어 길을 길 위 장애요소와 함께 볼 수 있어요.', route), '전남대에서 북구청까지 가는 휠체어 길을 길 위 장애요소와 함께 볼 수 있어요.')
  assert.ok(buildLeadSystem().includes('장소가 적혀 있으면 그 장소로 열리니 장소를 넣으라고 하지 않는다'))
  const ok = '북구청까지는 길찾기 버스 화면에서 도착지를 북구청으로 넣으면 저상버스로 가는 길과 타는 정류장의 도착 정보를 볼 수 있어요.'
  assert.equal(cleanLead(ok, GO_BUS), ok) // 12/4 실제 Haiku 글(도착지를 채우지 않던 때의 입력이라 맞는 말)
})

test('바로 가기 저상버스: 도착지가 채워져 열리면(안내 글 있음) 「넣으면」은 rejected, 채운 화면에 맞는 말은 통과', () => {
  const filled = {
    question: '북구청 가는 저상버스',
    history: [],
    kind: '바로 가기',
    cards: [{ title: '저상버스 도착', body: '도착 북구청으로 저상버스 길찾기를 열어요', meta: '저상버스로 가는 길과 타는 정류장에 오는 저상버스 도착 정보를 보는 길찾기' }],
  }
  assert.ok(buildLeadSystem().includes('「도착 ○○으로 저상버스 길찾기를 열어요」처럼 장소가 적혀 있으면'))
  assert.equal(cleanLead('북구청까지 가는 저상버스는 길찾기 버스 화면에서 도착지를 북구청으로 넣으면 타는 정류장과 정류장에 오는 저상버스 도착 정보를 볼 수 있어요.', filled), null)
  const ok = '북구청까지 가는 저상버스는 버스 길찾기에서 타는 정류장과 오는 저상버스 도착 정보를 볼 수 있어요.'
  assert.equal(cleanLead(ok, filled), ok)
  // 채우지 못한 장소(종류 이름)는 「직접 넣어요」가 붙고, 넣으라는 안내가 맞는 말이라 통과
  const generic = { ...filled, question: '병원 가는 저상버스', cards: [{ title: '저상버스 도착', body: '찾는 곳 병원', meta: '저상버스로 가는 길과 타는 정류장에 오는 저상버스 도착 정보를 보는 길찾기 · 장소는 화면에서 직접 넣어요' }] }
  const put = '병원까지 가는 저상버스는 버스 길찾기에서 도착지를 넣으면 타는 정류장과 도착 정보를 볼 수 있어요.'
  assert.equal(cleanLead(put, generic), put)
})

test('cleanLead 바로 가기: 도착 시각·노선 번호 짐작, 예시 빈자리(○○)는 rejected', () => {
  assert.equal(cleanLead('북구청 가는 저상버스가 곧 와요.', GO_BUS), null)
  assert.equal(cleanLead('북구청 가는 저상버스는 도착 예정 시간을 볼 수 있어요.', GO_BUS), null)
  assert.equal(cleanLead('북구청까지는 첨단09번 저상버스를 타면 돼요.', GO_BUS), null) // 카드·질문에 없는 숫자
  assert.equal(cleanLead('북구청까지 5분 뒤 저상버스가 와요.', GO_BUS), null)
  assert.equal(cleanLead('○○까지 가는 저상버스는 길찾기에서 볼 수 있어요.', GO_BUS), null)
  // 자료 카드에도 빈자리 검사는 같다
  const data = { question: '근처 화장실', history: [], kind: '장애인화장실', total: 3, cards: [{ title: '북구평생학습관', meta: '지금 위치에서 약 70m' }] }
  assert.equal(cleanLead('○○ 정류장에서 약 70m 떨어진 북구평생학습관이 제일 가까워요.', data), null)
  assert.equal(cleanLead('지금 위치에서 약 70m 떨어진 북구평생학습관이 제일 가까워요.', data), '지금 위치에서 약 70m 떨어진 북구평생학습관이 제일 가까워요.')
})

test('cleanLead: 카드에 거리가 없는데 가장 가깝다고 하거나, 카드에 없는데 지금 열려 있다고 하면 rejected', () => {
  const noDist = { question: '근처 장애인 화장실', history: [], kind: '장애인화장실', total: 99, cards: [{ title: '행복어울림센터', body: '개방화장실 · 장애인용 시설 10개 · 09:00~18:00(평일) 개방', meta: '북구 용봉로 105' }] }
  assert.equal(cleanLead('가장 가까운 곳은 행복어울림센터예요.', noDist), null)
  assert.equal(cleanLead('행복어울림센터는 지금 열려 있어요.', noDist), null)
  assert.equal(cleanLead('행복어울림센터에는 장애인용 시설이 10개 있고 평일 09:00~18:00에 열어요.', noDist), '행복어울림센터에는 장애인용 시설이 10개 있고 평일 09:00~18:00에 열어요.')
  const withDist = { ...noDist, cards: [{ ...noDist.cards[0], meta: '지금 위치에서 약 650m · 북구 용봉로 105' }] }
  assert.equal(cleanLead('가장 가까운 곳은 지금 위치에서 약 650m 떨어진 행복어울림센터예요.', withDist), '가장 가까운 곳은 지금 위치에서 약 650m 떨어진 행복어울림센터예요.')
  assert.equal(cleanLead('가장 가까운 곳은 약 900m 거리예요.', withDist), null) // 카드에 없는 숫자
})

test('cleanLead: 정류장 카드에 없는 「저상버스 정류장」 성질을 덧붙이면 rejected, 지시문에 조건·기준 정류장 규칙', () => {
  const stops = { question: '북구청 근처 저상버스 정류장', history: [], kind: '버스 정류장', total: 3, cards: [{ title: '북구청', body: '중흥동 버스정류장', meta: '기준 정류장 · 북구 중흥동' }, { title: '북구차량등록민원실', body: '중흥동 버스정류장', meta: '북구청 정류장에서 약 190m · 북구 중흥동' }] }
  assert.equal(cleanLead('북구차량등록민원실 정류장이 약 190m 거리예요. 세 곳 모두 저상버스 정류장으로 찾았어요.', stops), null)
  assert.equal(cleanLead('북구청 정류장이 바로 그 자리이고, 북구차량등록민원실 정류장은 약 190m 떨어져 있어요.', stops), '북구청 정류장이 바로 그 자리이고, 북구차량등록민원실 정류장은 약 190m 떨어져 있어요.')
  assert.equal(cleanLead('저상버스 도착은 정류장마다 달라요.', stops), '저상버스 도착은 정류장마다 달라요.') // 성질을 단정하지 않는 말은 통과
  const s = buildLeadSystem()
  assert.ok(s.includes('질문의 조건(저상버스·24시간·경사로 등)이 카드에 적혀 있지 않으면'))
  assert.ok(s.includes('「기준 정류장」이라고 적힌 카드는 질문한 곳 그 자리이니'))
  assert.ok(s.includes('「기준」「자료에 따르면」「~로 적혀 있어요」 같은 화면·자료 설명 말은 쓰지 않는다'))
})

test('cleanLead: 「카드에는 …」 같은 화면 설명 문장은 빼고, 「북구 카드 가맹점」 같은 자료 말은 둔다', () => {
  const stops = { question: '북구청 근처 저상버스 정류장', history: [], kind: '버스 정류장', total: 3, cards: [{ title: '북구차량등록민원실', body: '중흥동 버스정류장', meta: '북구청 정류장에서 약 190m · 북구 중흥동' }] }
  assert.equal(
    cleanLead('가장 가까운 곳은 북구차량등록민원실 정류장으로 약 190m예요. 다만 카드에는 저상버스 여부가 적혀 있지 않으니 확인해 보세요.', stops),
    '가장 가까운 곳은 북구차량등록민원실 정류장으로 약 190m예요.',
  )
  const v = { question: '북구청 근처 상품권 가맹점', history: [], kind: '상품권 가맹점', total: 9, cards: [{ title: '호선사', body: '소매업 · 북구 카드 가맹점', meta: '북구청 정류장에서 약 170m' }] }
  assert.equal(cleanLead('호선사는 북구청 정류장에서 약 170m이고 북구 카드 가맹점이에요.', v), '호선사는 북구청 정류장에서 약 170m이고 북구 카드 가맹점이에요.')
  assert.ok(buildLeadSystem().includes('「카드」「목록」「기준」'))
  assert.equal(cleanLead('호선사가 약 170m로 가장 가까워요. 셋 다 북구 카드 가맹점으로 적혀 있어요.', v), '호선사가 약 170m로 가장 가까워요.') // 「~로 적혀 있어요」 문장은 뺀다
})
