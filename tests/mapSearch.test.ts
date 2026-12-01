import { test } from 'node:test'
import assert from 'node:assert/strict'
import { searchView, makeLatest } from '../src/lib/routing/searchState.ts'
import { stepPick, busState, initialPick } from '../src/lib/routing/cards.ts'

test('검색 화면 상태', () => {
  assert.equal(searchView('', 'idle', 0), 'recommend')
  assert.equal(searchView('북구', 'ok', 3), 'results')
  assert.equal(searchView('북구', 'empty', 0), 'empty')
  assert.equal(searchView('북구', 'error', 0), 'error')
  assert.equal(searchView('북구', 'loading', 0), 'loading')
})
test('옛 응답 버리기', () => {
  const g = makeLatest()
  const a = g.next()
  const b = g.next()
  assert.ok(!g.isCurrent(a) && g.isCurrent(b))
})
test('가는 방법 고르기', () => {
  assert.equal(stepPick(['walk', 'bus'], 'walk', 'ArrowRight'), 'bus')
  assert.equal(stepPick(['walk', 'bus'], 'bus', 'ArrowRight'), 'bus')
  assert.equal(stepPick(['walk'], 'walk', 'a'), null)
  assert.equal(busState(false, false), 'none')
  assert.equal(initialPick(true, true, 'none'), 'detour')
  assert.equal(initialPick(false, true, 'ready'), 'bus')
})
