// 실행: node --import ./scripts/registerTs.mjs --test tests/speechInput.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectTranscript, getRecognizerCtor, mergeSpeech, speechErrorText } from '../src/lib/aiSearch/speechInput.ts'

const res = (t: string, isFinal: boolean) => ({ isFinal, length: 1, 0: { transcript: t } })

test('입력칸이 비어 있으면 인식된 글만 넣는다', () => {
  assert.equal(mergeSpeech('', '저상버스 ', '어디서', 120), '저상버스 어디서')
})

test('이미 쓴 글 뒤에 한 칸 띄우고 붙인다', () => {
  assert.equal(mergeSpeech('엘리베이터  ', '', '고장 났어요', 120), '엘리베이터 고장 났어요')
})

test('인식된 글이 없으면 원래 글 그대로', () => {
  assert.equal(mergeSpeech('안녕', '', '  ', 120), '안녕')
})

test('최대 글자 수를 넘기지 않는다', () => {
  assert.equal(mergeSpeech('가나', '다라마바사', '', 5), '가나 다라')
})

test('확정된 글과 중간 글을 나눠 모은다', () => {
  const r = collectTranscript([res('북구청 ', true), res('가는 길', false)])
  assert.deepEqual(r, { final: '북구청 ', interim: '가는 길' })
})

test('오류 코드별 한 줄, 직접 멈춤은 보이지 않음', () => {
  assert.equal(speechErrorText('aborted'), null)
  assert.match(speechErrorText('not-allowed')!, /마이크/)
  assert.match(speechErrorText('no-speech')!, /들리지/)
  assert.ok(speechErrorText('something-else'))
})

test('지원 여부: 표준·webkit 접두·없음', () => {
  class A {}
  assert.equal(getRecognizerCtor({ SpeechRecognition: A }), A)
  assert.equal(getRecognizerCtor({ webkitSpeechRecognition: A }), A)
  assert.equal(getRecognizerCtor({}), null)
})

import { typedWhileListening } from '../src/lib/aiSearch/speechInput.ts'
test('듣는 중 손으로 친 글은 인식 결과와 달라 멈춤 신호가 된다', () => {
  assert.equal(typedWhileListening('안녕', '안녕'), false)
  assert.equal(typedWhileListening('안녕하', '안녕'), true)
  assert.equal(typedWhileListening('아무거나', null), false)
})
