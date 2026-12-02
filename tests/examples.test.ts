import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, SEARCH_CHIPS, showAiPill, showAskChips } from '../src/lib/aiSearch/examples.ts'

test('검색 목록 예시 칩은 공통 예시 목록에서 고른 두 문장이다', () => {
  assert.equal(SEARCH_CHIPS.length, 2)
  for (const t of SEARCH_CHIPS) assert.ok(EXAMPLES.includes(t))
})

test('예시 칩: 엔진이 켜져 있고 물어볼 길이 있고 입력이 빈 화면일 때만', () => {
  assert.equal(showAskChips(true, true, 'recommend'), true)
  assert.equal(showAskChips(false, true, 'recommend'), false)
  assert.equal(showAskChips(true, false, 'recommend'), false)
  assert.equal(showAskChips(true, true, 'results'), false)
  assert.equal(showAskChips(true, true, 'loading'), false)
})

test('AI 표시: 엔진이 켜져 있고 검색 목록이 닫혀 있을 때만', () => {
  assert.equal(showAiPill(true, false), true)
  assert.equal(showAiPill(true, true), false)
  assert.equal(showAiPill(false, false), false)
})
