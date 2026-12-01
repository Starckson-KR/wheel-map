// 실행: node --import ./scripts/registerTs.mjs --test tests/telLinks.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { telParts, telUri } from '../src/lib/telLinks.ts'

const tels = (s: string) => telParts(s).filter((p) => p.tel).map((p) => p.tel)

test('telParts: 지역·휴대·대표번호는 숫자만 남긴 tel이 된다', () => {
  assert.deepEqual(tels('062-410-6382'), ['0624106382'])
  assert.deepEqual(tels('1577-1000'), ['15771000'])
  assert.deepEqual(tels('010-1234-5678'), ['01012345678'])
  assert.equal(telUri('0624106382'), 'tel:0624106382')
})

test('telParts: 국번 없이 129 같은 특수번호도 걸린다', () => {
  const p = telParts('보건복지상담센터 국번 없이 129')
  assert.deepEqual(p.filter((x) => x.tel), [{ text: '국번 없이 129', tel: '129' }])
  assert.equal(p[0].text, '보건복지상담센터 ')
})

test('telParts: 번호만 링크가 되고 글은 그대로 이어진다', () => {
  const src = '북구청 062-410-6382 (평일 9시~18시) / 1670-5529'
  const p = telParts(src)
  assert.equal(p.map((x) => x.text).join(''), src)
  assert.deepEqual(tels(src), ['0624106382', '16705529'])
})

test('telParts: 번호가 없으면 링크가 없고, 날짜·큰 숫자는 번호로 보지 않는다', () => {
  assert.deepEqual(tels('확인 필요'), [])
  assert.deepEqual(tels(''), [])
  assert.deepEqual(tels('2026-12-31까지, 12345-67890'), [])
})

test('혜택 데이터: 번호가 든 항목은 모두 tel로 바뀐다(데이터 문구는 그대로)', () => {
  const { items } = JSON.parse(readFileSync('data/benefits/benefits.json', 'utf8')) as { items: { contact: string }[] }
  const withNum = items.filter((b) => /\d{2,4}-\d{3,4}/.test(b.contact))
  assert.ok(withNum.length >= 10)
  for (const b of withNum) assert.ok(tels(b.contact).length >= 1, b.contact)
})
