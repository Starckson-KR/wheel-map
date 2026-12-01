// 실행: node --import ./scripts/registerTs.mjs --test tests/reportFab.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { reportFabTarget } from '../src/lib/tabs.ts'
import { TO, parseHash } from '../src/lib/nav.ts'

test('[제보+]: 어느 탭에서든 제보 탭의 「제보하기」와 같은 작성 주소로 간다', () => {
  for (const h of ['', '#/', '#/map', '#/report', '#/alerts', '#/me', '#/report?section=mine']) assert.equal(reportFabTarget(h), TO.newReport)
  const r = parseHash(TO.newReport)
  assert.equal(r.page, 'map')
  assert.equal(new URLSearchParams(r.query).get('go'), 'report')
})

test('[제보+]: 작성을 닫고 남은 같은 주소에서 다시 누르면 새 값이 붙어 다시 열린다', () => {
  const to = reportFabTarget(TO.newReport)
  assert.notEqual(to, TO.newReport)
  assert.ok(to.startsWith(TO.newReport + '&'))
  const q = new URLSearchParams(parseHash(to).query)
  assert.equal(q.get('go'), 'report')
})

import { reportReturnFor, rememberReportReturn, forgetReportReturn, takeReportReturn } from '../src/lib/tabs.ts'

test('돌아갈 곳: 홈·제보·혜택알림·내 정보에서 눌렀으면 그 화면, 지도에서 눌렀으면 없음', () => {
  assert.equal(reportReturnFor(''), '#/')
  assert.equal(reportReturnFor('#/'), '#/')
  assert.equal(reportReturnFor('#/alerts?section=benefits'), '#/alerts?section=benefits')
  assert.equal(reportReturnFor('#/me'), '#/me')
  assert.equal(reportReturnFor('#/report'), '#/report')
  assert.equal(reportReturnFor('#/map'), null)
  assert.equal(reportReturnFor(TO.newReport), null)
})

test('돌아갈 곳 기억: 한 번만 꺼내고, 다른 화면으로 옮겨 가면 버린다', () => {
  rememberReportReturn(TO.newReport, '#/alerts')
  assert.equal(takeReportReturn(), '#/alerts')
  assert.equal(takeReportReturn(), null)
  rememberReportReturn(TO.newReport, '#/me')
  forgetReportReturn('#/report') // 제보 탭으로 옮겨 감
  assert.equal(takeReportReturn(), null)
  rememberReportReturn(TO.newReport, '#/map') // 지도에서 눌렀다
  assert.equal(takeReportReturn(), null)
})
