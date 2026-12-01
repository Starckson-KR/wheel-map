// 실행: node --import ./scripts/registerTs.mjs --test tests/genericPlaces.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { GENERIC_PLACES, isGenericPlace, shownActions } from '../src/lib/aiSearch/chat.ts'
import { GENERIC_PLACES as WORKER_GENERIC_PLACES, cleanActions } from '../worker/src/answerCore.ts'

test('일반 장소 목록: 앱과 Worker의 목록이 어긋나면 실패한다(배포 단위가 달라 복사해 둔 것)', () => {
  assert.deepEqual([...GENERIC_PLACES].sort(), [...WORKER_GENERIC_PLACES].sort())
})

test('isGenericPlace: 종류 이름만 막고 구체적인 장소는 막지 않는다', () => {
  assert.equal(isGenericPlace('병원'), true)
  assert.equal(isGenericPlace('  병원  '), true) // 앞뒤 공백
  assert.equal(isGenericPlace('큰 병원'), true) // 가운데 공백은 없애고 비교 → 큰병원
  assert.equal(isGenericPlace('병원이에요'), false) // 말끝이 붙으면 종류 이름이 아니라 문장
  assert.equal(isGenericPlace('전남대학교병원'), false) // 구체적 장소는 길찾기를 막으면 안 된다
  assert.equal(isGenericPlace('북구청'), false)
  assert.equal(isGenericPlace(''), false)
  assert.equal(isGenericPlace(undefined), false)
})

test('shownActions·cleanActions: 같은 입력에서 앱과 Worker가 같은 쪽으로 판단한다', () => {
  for (const to of ['병원', ' 큰 병원 ', '전남대학교병원', '병원이에요']) {
    const appHides = shownActions([{ id: 'route', to }]).length === 0
    const workerHides = !cleanActions([{ id: 'route', to }], new Set()).some((a) => a.id === 'route' && a.to)
    assert.equal(appHides, workerHides, to)
  }
})
