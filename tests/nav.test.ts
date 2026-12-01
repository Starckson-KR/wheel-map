// 실행: node --import ./scripts/registerTs.mjs --test tests/nav.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { withoutReportGo, withoutRouteGo } from '../src/lib/nav.ts'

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

test('길찾기를 닫은 뒤 주소: go=route와 장소 말만 지운다', () => {
  assert.equal(withoutRouteGo('#/map?go=route'), '#/map')
  assert.equal(withoutRouteGo('#/map?go=route&to=%EB%B6%81%EA%B5%AC%EC%B2%AD&from=a&mode=bus'), '#/map')
  assert.equal(withoutRouteGo('#/map?go=report&to=a'), null)
  assert.equal(withoutRouteGo('#/map'), null)
})
