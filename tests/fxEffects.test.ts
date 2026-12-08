// 발표용 연출 효과(12/8)의 계산 부분: 색종이 사방 터짐, 핀 톡톡 순서, 경로선 그리기, 고리 채움 비율
import test from 'node:test'
import assert from 'node:assert/strict'
import { BURST_MAX_PX, BURST_MIN_PX, makeBurst } from '../src/lib/confetti.ts'
import { PIN_POP_MAX, popOrder } from '../src/lib/pinPop.ts'
import { cumLen, easeInOut, headAt, type Pt } from '../src/lib/routeDraw.ts'
import { nextFraction } from '../src/lib/rewards.ts'

test('색종이: 360도 네 방향 모두로 퍼지고 거리는 정한 범위 안', () => {
  const ps = makeBurst(30, 11)
  assert.equal(ps.length, 30)
  const quad = new Set(ps.map((p) => (p.dx >= 0 ? 'r' : 'l') + (p.dy >= 0 ? 'd' : 'u')))
  assert.equal(quad.size, 4)
  for (const p of ps) {
    const d = Math.hypot(p.dx, p.dy)
    assert.ok(d >= BURST_MIN_PX - 1 && d <= BURST_MAX_PX + 1, `거리 ${d}`)
    assert.ok(p.dur >= 1100 && p.dur <= 1500)
  }
  assert.deepEqual(makeBurst(30, 11), ps) // 같은 seed면 같은 결과
})

test('핀 톡톡: 화면 안 핀이 가운데에서 가까운 순으로 번호를 받고 나머지는 한꺼번에', () => {
  const pts = [
    { x: 10, y: 10 }, // 구석
    { x: 200, y: 300 }, // 가운데
    { x: 500, y: 300 }, // 화면 밖
    { x: 220, y: 320 },
  ]
  assert.deepEqual(popOrder(pts, 400, 600), [2, 0, 3, 1])
  const many = Array.from({ length: 40 }, (_, i) => ({ x: 10 + i * 9, y: 300 }))
  const o = popOrder(many, 400, 600)
  assert.equal(new Set(o.filter((n) => n < PIN_POP_MAX)).size, PIN_POP_MAX)
  assert.equal(o.filter((n) => n === PIN_POP_MAX).length, 40 - PIN_POP_MAX)
  assert.deepEqual(popOrder([], 400, 600), [])
})

test('경로선 그리기: 길이에 맞춰 앞부분만 잘라 낸다', () => {
  const path: Pt[] = [[0, 0], [0, 10], [10, 10]]
  const cum = cumLen(path)
  assert.deepEqual(cum, [0, 10, 20])
  assert.deepEqual(headAt(path, cum, 0), { n: 1, tip: null })
  assert.deepEqual(headAt(path, cum, 5), { n: 1, tip: [0, 5] })
  assert.deepEqual(headAt(path, cum, 10), { n: 2, tip: null })
  assert.deepEqual(headAt(path, cum, 15), { n: 2, tip: [5, 10] })
  assert.deepEqual(headAt(path, cum, 20), { n: 3, tip: null })
  assert.deepEqual(headAt(path, cum, 99), { n: 3, tip: null })
  assert.deepEqual(headAt([], [0], 1), { n: 0, tip: null })
  assert.equal(easeInOut(0), 0)
  assert.equal(easeInOut(1), 1)
  assert.equal(easeInOut(0.5), 0.5)
})

test('고리 채움: 둘 중 하나면 많은 쪽, 모두면 평균, 다음 칭호가 없으면 가득', () => {
  assert.equal(nextFraction(null), 1)
  assert.equal(nextFraction({ name: 'a', how: '', progress: [{ label: 'x', now: 1, need: 4 }] }), 0.25)
  assert.equal(nextFraction({ name: 'a', how: '', anyOf: true, progress: [{ label: 'x', now: 1, need: 4 }, { label: 'y', now: 3, need: 4 }] }), 0.75)
  assert.equal(nextFraction({ name: 'a', how: '', progress: [{ label: 'x', now: 9, need: 4 }, { label: 'y', now: 2, need: 4 }] }), 0.75)
})
