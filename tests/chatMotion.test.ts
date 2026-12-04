import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ASK_FLY, CLOSE_S, FULL_PATH, SCATTER_X, calmFor, chatMotion, flyId, flyKeyFor, foldPx, insetPath, originInset, rootMotion, scatterOf } from '../src/lib/aiSearch/chatMotion.ts'

test('calmFor: 앱 설정만 따른다(기기 설정은 무시, 11/18 결정)', () => {
  assert.equal(calmFor(false, false), false)
  assert.equal(calmFor(true, false), false)
  assert.equal(calmFor(false, true), true)
  assert.equal(calmFor(true, true), true)
})

test('originInset: 검색창 상자를 화면 안쪽 여백으로 바꾼다', () => {
  const i = originInset({ left: 16, top: 300, width: 358, height: 60 }, 390, 844)
  assert.deepEqual(i, { top: 300, right: 16, bottom: 484, left: 16, round: 30 })
  assert.equal(insetPath(i), 'inset(300px 16px 484px 16px round 30px)')
  assert.equal(FULL_PATH, 'inset(0px 0px 0px 0px round 0px)')
})

test('originInset: 상자가 없거나 화면 밖이면 화면 가운데 알약 자리로 대신한다', () => {
  const want = originInset(null, 390, 844)
  assert.ok(want.top > 0 && want.bottom > 0 && want.left === 16 && want.right === 16)
  assert.deepEqual(originInset({ left: 16, top: 900, width: 358, height: 60 }, 390, 844), want)
  assert.deepEqual(originInset({ left: 16, top: -200, width: 358, height: 60 }, 390, 844), want)
  assert.deepEqual(originInset({ left: 0, top: 0, width: 0, height: 0 }, 390, 844), want)
})

test('originInset: 화면에 걸친 상자는 화면 안으로 당기고, 여백은 음수가 되지 않는다', () => {
  const i = originInset({ left: -20, top: 820, width: 500, height: 60 }, 390, 844)
  assert.deepEqual(i, { top: 784, right: 0, bottom: 0, left: 0, round: 30 })
  const tiny = originInset({ left: 100, top: 100, width: 10, height: 10 }, 390, 844)
  assert.equal(390 - tiny.left - tiny.right, 44)
  assert.equal(844 - tiny.top - tiny.bottom, 44)
})

test('scatterOf: 누른 줄은 남고 나머지는 먼 쪽으로 빠진다', () => {
  assert.deepEqual(scatterOf(1, 1), { x: 0, delay: 0, stay: true })
  assert.equal(scatterOf(0, 1).x, -SCATTER_X)
  assert.equal(scatterOf(2, 1).x, SCATTER_X)
  assert.equal(scatterOf(2, 0).delay > scatterOf(1, 0).delay, true)
  // 입력칸에서 보냈으면(-1) 모두 빠지고 좌우로 번갈아 간다
  assert.deepEqual([0, 1, 2, 3].map((i) => scatterOf(i, -1).stay), [false, false, false, false])
  assert.equal(scatterOf(0, -1).x, -scatterOf(1, -1).x)
})

test('flyId: 앞뒤 공백이 달라도 같은 이름', () => {
  assert.equal(flyId(' 가나다 '), flyId('가나다'))
})

test('flyKeyFor: 예시 줄을 눌렀으면 그 줄, 윗면 입력칸에서 보냈으면 입력칸이 말풍선으로 날아간다', () => {
  const ex = ['가', '나', '다', '라']
  assert.equal(flyKeyFor(false, 3, ex), flyId('라'))
  assert.equal(flyKeyFor(false, -1, ex), ASK_FLY)
  assert.equal(flyKeyFor(false, 9, ex), ASK_FLY)
  // 첫 화면에서 시작하지 않았거나(홈에서 바로 넘어온 질문) 줄이기면 날아가지 않는다
  assert.equal(flyKeyFor(false, null, ex), undefined)
  assert.equal(flyKeyFor(true, 1, ex), undefined)
  assert.equal(flyKeyFor(true, -1, ex), undefined)
  assert.ok(!ex.map(flyId).includes(ASK_FLY))
})

test('foldPx: 파란 윗면을 흰 위 줄 높이만 남기고 접는다. 잴 수 없으면 접지 않는다', () => {
  assert.equal(foldPx(250, 56), 194)
  assert.equal(foldPx(40, 56), 0)
  assert.equal(foldPx(0, 56), 0)
  assert.equal(foldPx(250, 0), 0)
})

// 값 묶음 전체를 훑어 움직이는 속성과 가장 늦게 끝나는 시각을 모은다
type Found = { keys: Set<string>; maxDuration: number; maxEnd: number }
function scan(v: unknown, found: Found, inTransition = false): Found {
  if (typeof v === 'function') return scan((v as (n: number) => unknown)(2), found, inTransition)
  if (!v || typeof v !== 'object') return found
  const o = v as Record<string, unknown>
  if (inTransition || 'duration' in o || 'type' in o) {
    const d = typeof o.duration === 'number' ? o.duration : o.type === 'spring' ? 0.4 : 0
    const delay = typeof o.delay === 'number' ? o.delay : 0
    found.maxDuration = Math.max(found.maxDuration, typeof o.duration === 'number' ? o.duration : 0)
    found.maxEnd = Math.max(found.maxEnd, d + delay)
  }
  for (const [k, x] of Object.entries(o)) {
    if (k === 'transition') scan(x, found, true)
    else if (inTransition) {
      if (x && typeof x === 'object') scan(x, found, true)
    } else if (typeof x === 'number' || typeof x === 'string') found.keys.add(k)
    else scan(x, found, false)
  }
  return found
}
const fresh = (): Found => ({ keys: new Set(), maxDuration: 0, maxEnd: 0 })

test('줄이기: 투명도만 바뀌고 0.15초를 넘지 않는다', () => {
  const mo = chatMotion(true)
  const f = scan({ ...mo, root: rootMotion(true, originInset(null, 390, 844)) }, fresh())
  assert.deepEqual([...f.keys], ['opacity'])
  assert.ok(f.maxDuration <= 0.15, String(f.maxDuration))
  assert.equal(mo.fly, null)
})

test('보통: 열기 0.9초·닫기 0.25초·질문 시작 0.6초 안에 끝난다', () => {
  const mo = chatMotion(false, () => 1)
  const from = originInset({ left: 16, top: 300, width: 358, height: 60 }, 390, 844)
  const root = rootMotion(false, from)
  // 열기: 면 + 첫 화면 조각의 show
  const show = (x: Record<string, unknown>) => x.show
  const open = scan([root.animate, mo.scrim.animate, ...[mo.first, mo.hero, mo.heroBg, mo.bar, mo.title, mo.sheet, mo.ask, mo.label, mo.ex].map(show)], fresh())
  assert.ok(open.maxEnd <= 0.9, 'open ' + open.maxEnd)
  // 닫기
  const close = scan([root.exit, mo.scrim.exit], fresh())
  assert.ok(close.maxEnd <= 0.25 && CLOSE_S <= 0.25, 'close ' + close.maxEnd)
  // 질문 시작: 첫 화면 조각의 out + 말풍선 + 바닥 입력칸 + 답 표시
  const out = (x: Record<string, unknown>) => x.out
  const start = scan([...[mo.first, mo.hero, mo.title, mo.ask, mo.label, mo.ex].map(out), mo.rise.animate, mo.foot.animate, mo.reply.animate, mo.fly], fresh())
  assert.ok(start.maxEnd <= 0.6 + 1e-9, 'start ' + start.maxEnd) // 스프링은 0.4초로 어림한다
})

test('보통: 누른 줄은 옆으로 빠지지 않고 제자리에서 말풍선에 자리를 넘긴다', () => {
  const mo = chatMotion(false, () => 1)
  const out = mo.ex.out as (i: number) => Record<string, unknown>
  assert.equal(out(1).x, undefined)
  assert.equal(out(1).opacity, 0)
  assert.equal(out(0).x, -SCATTER_X)
  assert.equal(out(2).x, SCATTER_X)
})

test('보통: 윗면 입력칸에서 보내면 입력칸이 제자리에서 말풍선으로 넘어가고, 예시 줄을 누르면 입력칸이 위로 빠진다', () => {
  const ask = (picked: number) => (chatMotion(false, () => picked).ask.out as () => Record<string, unknown>)()
  assert.equal(ask(-1).y, undefined) // 제자리에서 말풍선에 자리를 넘긴다
  assert.equal(ask(2).y, -10)
  // 예시 줄 네 개가 모두 빠진다
  const ex = chatMotion(false, () => -1).ex.out as (i: number) => Record<string, unknown>
  assert.deepEqual([0, 1, 2, 3].map((i) => ex(i).opacity), [0, 0, 0, 0])
})

test('보통: 파란 윗면은 잰 높이만큼 위로 접힌다(transform·opacity·clip-path만 쓴다)', () => {
  const mo = chatMotion(false, () => 0, () => 194)
  assert.equal((mo.hero.out as () => Record<string, unknown>)().clipPath, 'inset(0px 0px 194px 0px)')
  assert.equal((mo.hero.show as Record<string, unknown>).clipPath, 'inset(0px 0px 0px 0px)')
  const f = scan({ ...mo, fly: null, root: rootMotion(false, originInset(null, 390, 844)) }, fresh())
  const allowed = ['opacity', 'clipPath', 'x', 'y', 'scale', 'scaleY']
  for (const k of f.keys) assert.ok(allowed.includes(k), k)
})

// 12/3 점검 가-8: 「새 대화」 직후 곧바로 물으면 사라지던 목록이 투명한 채 굳었다 → 목록에 다시 보이기 값이 있어야 한다
test('list: 사라지기만 있지 않고 다시 보이기(opacity 1)도 있다(보통·줄이기 둘 다)', () => {
  for (const calm of [false, true]) {
    const l = chatMotion(calm).list
    assert.equal((l.animate as { opacity: number }).opacity, 1, `calm=${calm}`)
    assert.equal((l.exit as { opacity: number }).opacity, 0, `calm=${calm}`)
  }
})
