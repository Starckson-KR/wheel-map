// 실행: node --import ./scripts/registerTs.mjs --test tests/live.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { liveKey, liveMessage } from '../src/lib/aiSearch/live.ts'
import { newTurn } from '../src/lib/aiSearch/chat.ts'
import type { AnswerFinal, Turn } from '../src/lib/aiSearch/chatTypes.ts'

const fin = (p: Partial<AnswerFinal>): AnswerFinal => ({ kind: 'answer', need: '', answer: '', sources: [], actions: [], followups: [], notice: '', ...p })
const done = (final: AnswerFinal, text = ''): Turn => ({ ...newTurn(1, '질문'), phase: 'done', final, text })

test('화면 읽기 한 줄: 질문이 없거나 답이 흘러나오는 중에는 비어 있다(글자마다 읽히지 않는다)', () => {
  assert.equal(liveMessage(undefined), '')
  assert.equal(liveMessage({ ...newTurn(1, '질문'), phase: 'working', text: '흘러나오는 글' }), '')
})

test('화면 읽기 한 줄: 답이 끝나면 답 전체, 실패하면 안내 문구', () => {
  assert.equal(liveMessage(done(fin({ answer: '신청은 주민센터에서 해요.' }))), '신청은 주민센터에서 해요.')
  assert.equal(liveMessage({ ...newTurn(2, '질문'), phase: 'failed', fail: 'busy' }), '지금은 답하기 어려워요. 잠시 뒤에 다시 물어봐 주세요.')
  assert.equal(liveMessage({ ...newTurn(3, '질문'), phase: 'failed', fail: 'error' }), '답을 가져오지 못했어요.')
})

test('화면 읽기 한 줄: 되묻기·범위 밖·못 찾음도 알린다', () => {
  assert.match(liveMessage(done(fin({ kind: 'clarify', clarify: { question: '어디로 가세요?', options: ['병원', '약국'] } }))), /^어디로 가세요\? 아래에서 고르거나/)
  assert.equal(liveMessage(done(fin({ kind: 'clarify', clarify: { question: '어디로 가세요?', options: [] } }))), '어디로 가세요?')
  assert.equal(liveMessage(done(fin({ kind: 'out_of_scope' }))), '이건 제가 답하기 어려워요.')
  assert.equal(liveMessage(done(fin({ kind: 'not_found' }))), '공공 사이트에서 답을 찾지 못했어요.')
})

test('알림 이름표: 같은 턴·같은 내용이면 같은 이름표(두 번 알리지 않는다), 흘러나오는 중에는 비어 있다', () => {
  const t1 = done(fin({ answer: '신청은 주민센터에서 해요.' }))
  const t1b = { ...t1, steps: [] } // 같은 턴이 다시 그려져도(상태가 한 번 더 바뀌어도)
  assert.equal(liveKey(t1), liveKey(t1b))
  assert.notEqual(liveKey(t1), '')
  assert.notEqual(liveKey(t1), liveKey({ ...t1, id: 2 }))
  assert.equal(liveKey({ ...newTurn(3, '질문'), phase: 'working' }), '')
  assert.equal(liveKey(undefined), '')
})
