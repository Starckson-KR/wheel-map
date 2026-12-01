// 실행: node --import ./scripts/registerTs.mjs --test tests/nav.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { withoutReportGo } from '../src/lib/nav.ts'

test('제보 작성을 닫은 뒤 주소: go=report와 r만 지운다', () => {
  assert.equal(withoutReportGo('#/map?go=report'), '#/map')
  assert.equal(withoutReportGo('#/map?go=report&r=abc'), '#/map')
  assert.equal(withoutReportGo('#/map?go=report&type=ramp&r=1'), '#/map?type=ramp')
})

test('제보 작성이 아닌 주소는 건드리지 않는다(null)', () => {
  assert.equal(withoutReportGo('#/map'), null)
  assert.equal(withoutReportGo('#/map?go=route'), null)
  assert.equal(withoutReportGo('#/map?report=abc'), null)
})
