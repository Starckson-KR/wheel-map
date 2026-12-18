// 실행: node --import ./scripts/registerTs.mjs --test tests/speechSession.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { getRecognizerCtor, startSpeechSession } from '../src/lib/aiSearch/speechInput.ts'
import type { RecognizerCtor, SpeechSessionOptions } from '../src/lib/aiSearch/speechInput.ts'

const res = (t: string, isFinal: boolean) => ({ isFinal, length: 1, 0: { transcript: t } })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

class Fake {
  static last: Fake | null = null
  static startThrows = false
  static stopWorks = true
  lang = ''; continuous = false; interimResults = false; maxAlternatives = 1
  onresult: any = null; onerror: any = null; onend: any = null; onstart: any = null
  started = 0; stopped = 0; aborted = 0
  constructor() { Fake.last = this }
  start() { if (Fake.startThrows) throw new Error('InvalidStateError'); this.started++ }
  stop() { this.stopped++; if (Fake.stopWorks) queueMicrotask(() => this.onend?.()) }
  abort() { this.aborted++ }
}
function setup(extra: Partial<SpeechSessionOptions> = {}) {
  Fake.last = null; Fake.startThrows = false; Fake.stopWorks = true
  const log = { text: [] as string[], state: [] as boolean[], err: [] as (string | null)[] }
  const s = startSpeechSession({
    Ctor: Fake as unknown as RecognizerCtor, base: '', maxChars: 120,
    onText: (t) => log.text.push(t), onState: (b) => log.state.push(b), onError: (m) => log.err.push(m),
    startTimeoutMs: 40, stopGraceMs: 30, maxMs: 200, ...extra,
  })
  return { s, log, f: Fake.last! }
}
const last = <T,>(a: T[]) => a[a.length - 1]

test('정상: 듣기 시작 → 결과 입력 → 끝', () => {
  const { s, log, f } = setup()
  assert.equal(last(log.state), true)
  f.onstart(); f.onresult({ resultIndex: 0, results: [res('저상버스', false)] })
  f.onresult({ resultIndex: 0, results: [res('저상버스 어디', true)] })
  f.onend()
  assert.equal(last(log.text), '저상버스 어디')
  assert.equal(last(log.state), false)
  assert.equal(last(log.err), null)
  assert.equal(s.isActive(), false)
})

test('start()가 예외를 던지면 듣는 중이 되지 않고 문구가 보인다', () => {
  Fake.startThrows = true
  const log = { state: [] as boolean[], err: [] as (string | null)[] }
  const s = startSpeechSession({ Ctor: Fake as unknown as RecognizerCtor, base: '', maxChars: 9, onText() {}, onState: (b) => log.state.push(b), onError: (m) => log.err.push(m) })
  Fake.startThrows = false
  assert.equal(log.state.includes(true), false)
  assert.equal(last(log.state), false)
  assert.ok(last(log.err))
  assert.equal(s.isActive(), false)
})

test('생성자가 예외를 던져도 묶이지 않는다', () => {
  const log = { state: [] as boolean[], err: [] as (string | null)[] }
  startSpeechSession({ Ctor: class { constructor() { throw new Error('x') } } as unknown as RecognizerCtor, base: '', maxChars: 9, onText() {}, onState: (b) => log.state.push(b), onError: (m) => log.err.push(m) })
  assert.equal(last(log.state), false)
  assert.ok(last(log.err))
})

test('결과 없이 onend가 바로 오면 들리지 않았다는 문구', () => {
  const { log, f } = setup()
  f.onend()
  assert.equal(last(log.state), false)
  assert.match(last(log.err)!, /들리지/)
})

for (const [code, re] of [['network', /연결/], ['not-allowed', /마이크/], ['no-speech', /들리지/]] as const) {
  test(`onerror ${code}: 문구가 보이고 끝난다(onend가 안 와도)`, () => {
    const { s, log, f } = setup()
    f.onerror({ error: code })
    assert.equal(last(log.state), false)
    assert.match(last(log.err)!, re)
    assert.equal(s.isActive(), false)
    f.onend?.() // 뒤늦게 와도 문제없음
    assert.equal(log.state.filter((b) => !b).length, 1)
  })
}

test('onend가 끝내 오지 않아도 시작 신호가 없으면 시간 제한으로 풀린다', async () => {
  const { log } = setup()
  await wait(80)
  assert.equal(last(log.state), false)
  assert.match(last(log.err)!, /응답하지/)
})

test('멈춤을 눌렀는데 onend가 안 오면 유예 시간 뒤 풀린다', async () => {
  const { s, log, f } = setup()
  Fake.stopWorks = false
  f.onstart(); f.onresult({ resultIndex: 0, results: [res('안녕', false)] })
  s.stop()
  assert.equal(last(log.state), true)
  await wait(60)
  assert.equal(last(log.state), false)
  assert.equal(last(log.text), '안녕')
  assert.equal(last(log.err), null)
})

test('연속으로 두 번 누르면 두 번째에서 바로 끝난다', () => {
  const { s, log, f } = setup()
  Fake.stopWorks = false
  f.onstart()
  s.stop()
  s.stop()
  assert.equal(last(log.state), false)
  assert.equal(s.isActive(), false)
})

test('듣는 중 화면 이동(취소)하면 조용히 끝나고 이후 이벤트는 무시', () => {
  const { s, log, f } = setup()
  f.onstart()
  s.cancel()
  assert.equal(last(log.state), false)
  assert.equal(f.aborted, 1)
  assert.equal(f.onresult, null)
  assert.equal(last(log.err), null)
})

test('아이폰 Safari: 멈춘 뒤 확정 결과가 onend 직전에 와도 글이 들어간다', () => {
  const { s, log, f } = setup()
  Fake.stopWorks = false
  f.onstart()
  s.stop()
  f.onresult({ resultIndex: 0, results: [res('휠체어', true), res(' 병원', true)] })
  f.onend()
  assert.equal(last(log.text), '휠체어 병원')
  assert.equal(last(log.err), null)
})

test('아이폰 Safari: 결과 목록이 비어 있어도 멈추지 않는다', () => {
  const { log, f } = setup()
  f.onstart(); f.onresult({ resultIndex: 0, results: [] }); f.onend()
  assert.equal(last(log.state), false)
})

test('최대 듣는 시간이 지나면 스스로 멈춘다', async () => {
  const { log, f } = setup({ maxMs: 30, stopGraceMs: 20 })
  Fake.stopWorks = false
  f.onstart()
  await wait(90)
  assert.equal(f.stopped, 1)
  assert.equal(last(log.state), false)
})

test('Electron은 생성자가 있어도 지원하지 않는 것으로 본다', () => {
  class A {}
  assert.equal(getRecognizerCtor({ webkitSpeechRecognition: A, navigator: { userAgent: 'Mozilla Electron/30.0 Chrome' } }), null)
  assert.equal(getRecognizerCtor({ webkitSpeechRecognition: A, navigator: { userAgent: 'Chrome' } }), A)
})

test('service-not-allowed: 막힘 안내와 onBlocked, not-allowed는 onBlocked 없음', () => {
  let blocked = 0
  const a = setup({ onBlocked: () => blocked++ })
  a.f.onerror({ error: 'service-not-allowed' })
  assert.equal(blocked, 1)
  assert.match(a.log.err.at(-1)!, /이 기기에서는 말로 입력을 쓸 수 없어요/)
  const b = setup({ onBlocked: () => blocked++ })
  b.f.onerror({ error: 'not-allowed' })
  assert.equal(blocked, 1)
  assert.match(b.log.err.at(-1)!, /마이크를 쓸 수 없어요/)
})

test('막힘 표시는 저장소에 남고 없으면 false', async () => {
  const { isSpeechBlocked, markSpeechBlocked } = await import('../src/lib/aiSearch/speechInput.ts')
  const m = new Map<string, string>()
  const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
  assert.equal(isSpeechBlocked(st), false)
  markSpeechBlocked(st)
  assert.equal(isSpeechBlocked(st), true)
  assert.equal(isSpeechBlocked(null), false)
})
