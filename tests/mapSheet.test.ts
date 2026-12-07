// 실행: node --import ./scripts/registerTs.mjs --test tests/mapSheet.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { engineFromStatus, homeChatShown, probeEngine, sheetShown, sheetTurns, ensureEngineProbe, useMapSheet, sheetActions } from '../src/lib/aiSearch/mapSheet.ts'
import { newTurn } from '../src/lib/aiSearch/chat.ts'

test('엔진 켜짐 판별: 400·413·429는 켜짐, 404·405·503·403은 꺼짐, 그 밖은 모름', () => {
  for (const s of [400, 413, 429]) assert.equal(engineFromStatus(s), 'on', String(s))
  for (const s of [404, 405, 503, 403]) assert.equal(engineFromStatus(s), 'off', String(s))
  for (const s of [200, 500, 502, 504]) assert.equal(engineFromStatus(s), 'unknown', String(s))
  assert.equal(engineFromStatus(null), 'unknown')
})

test('엔진 탐지: 빈 질문을 /answer로 보내고 응답 상태로 판단, 네트워크 오류는 모름', async () => {
  let seen: { url: string; body: string; method: string } | null = null
  const f = ((url: string, init: RequestInit) => {
    seen = { url, body: String(init.body), method: String(init.method) }
    return Promise.resolve(new Response('{}', { status: 400 }))
  }) as unknown as typeof fetch
  assert.equal(await probeEngine('http://x.test/', f), 'on')
  assert.deepEqual(seen, { url: 'http://x.test/answer', body: '{}', method: 'POST' })
  assert.equal(await probeEngine('http://x.test', (() => Promise.resolve(new Response('', { status: 404 }))) as unknown as typeof fetch), 'off')
  assert.equal(await probeEngine('http://x.test', (() => Promise.reject(new Error('down'))) as unknown as typeof fetch), 'unknown')
})

test('엔진 탐지 기억: 알게 되면 다시 묻지 않고, 동시에 부르면 한 번만 보낸다', async () => {
  useMapSheet.setState({ engine: 'unknown' })
  let n = 0
  const f = (() => {
    n++
    return Promise.resolve(new Response('{}', { status: 404 }))
  }) as unknown as typeof fetch
  await Promise.all([ensureEngineProbe('http://x.test', f), ensureEngineProbe('http://x.test', f)])
  assert.equal(n, 1)
  assert.equal(useMapSheet.getState().engine, 'off')
  await ensureEngineProbe('http://x.test', f)
  assert.equal(n, 1)
})

test('시트에는 직전 두 턴만', () => {
  const t = (i: number) => newTurn(i, `질문${i}`)
  assert.deepEqual(sheetTurns([]).length, 0)
  assert.deepEqual(sheetTurns([t(1)]).map((x) => x.id), [1])
  assert.deepEqual(sheetTurns([t(1), t(2), t(3), t(4)]).map((x) => x.id), [3, 4])
})

test('시트가 보이는 조건: 지도 탭이 보이고, 앞에 다른 화면이 없고, 대화가 열렸거나 빈 시트를 열어 둔 때', () => {
  const base = { chatOpen: false, asking: false, active: true, suspended: false }
  assert.equal(sheetShown(base), false)
  assert.equal(sheetShown({ ...base, chatOpen: true }), true)
  assert.equal(sheetShown({ ...base, asking: true }), true)
  assert.equal(sheetShown({ ...base, chatOpen: true, active: false }), false, '다른 탭이면 안 보임')
  assert.equal(sheetShown({ ...base, chatOpen: true, suspended: true }), false, '길찾기·상세가 앞에 있으면 안 보임')
})

test('홈을 덮는 대화: 홈에서 연 것만. 지도에서 이어 간 대화는 홈으로 나가도 덮지 않고 시트를 닫으면 풀린다', () => {
  assert.equal(homeChatShown({ chatOpen: true, onMap: false }), true)
  assert.equal(homeChatShown({ chatOpen: true, onMap: true }), false)
  assert.equal(homeChatShown({ chatOpen: false, onMap: false }), false)
  sheetActions.own()
  sheetActions.peek()
  sheetActions.expand()
  sheetActions.openAsk()
  assert.equal(useMapSheet.getState().onMap, true)
  sheetActions.reset()
  assert.equal(useMapSheet.getState().onMap, false)
})

test('시트 동작: 열기·접기·펼치기·닫기', () => {
  useMapSheet.setState({ asking: false, mode: 'full' })
  sheetActions.openAsk()
  assert.deepEqual([useMapSheet.getState().asking, useMapSheet.getState().mode], [true, 'full'])
  sheetActions.peek()
  assert.equal(useMapSheet.getState().mode, 'peek')
  sheetActions.expand()
  assert.equal(useMapSheet.getState().mode, 'full')
  sheetActions.reset()
  assert.equal(useMapSheet.getState().asking, false)
})

import { settledTop } from '../src/lib/sheetMotion.ts'
test('시트 최종 윗선: 등장 움직임 중이면 이동 거리를 빼고, 아니면 보이는 그대로', () => {
  assert.equal(settledTop(841, 277, true), 564) // 아직 화면 밖에서 대기 중
  assert.equal(settledTop(700, 136, true), 564) // 올라오는 중
  assert.equal(settledTop(651, 410, false), 651) // 끌어 내린 홈 시트는 보이는 자리
  assert.equal(settledTop(564, 0, true), 564)
  assert.equal(settledTop(564, NaN, true), 564)
})
