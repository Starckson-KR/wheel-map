// 실행: node --import ./scripts/registerTs.mjs --test tests/mapHold.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdBack } from '../src/lib/aiSearch/mapHold.ts'

// 화면 없이 확인하는 가짜 요소(속성·하위 요소만 흉내)
class Fake {
  tag: string
  attrs = new Map<string, string>()
  kids: Fake[] = []
  constructor(tag: string, attrs: Record<string, string> = {}) {
    this.tag = tag
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
  }
  hasAttribute(k: string) { return this.attrs.has(k) }
  getAttribute(k: string) { return this.attrs.get(k) ?? null }
  setAttribute(k: string, v: string) { this.attrs.set(k, v) }
  removeAttribute(k: string) { this.attrs.delete(k) }
  matches(_s: string) { return this.tag === 'button' || this.attrs.has('tabindex') }
  querySelectorAll(sel: string) {
    const out: Fake[] = []
    const walk = (n: Fake) => n.kids.forEach((c) => { if (sel.startsWith('[data-held-tab]') ? c.attrs.has('data-held-tab') : c.matches(sel)) out.push(c); walk(c) })
    walk(this)
    return { forEach: (f: (e: Fake) => void) => out.forEach(f) }
  }
}

test('지도 뒤 막기: 점·버튼을 Tab과 화면 읽기에서 빼고, 해제하면 원래 값으로 돌린다', () => {
  const root = new Fake('div')
  const dot = new Fake('div', { tabindex: '0', role: 'button' })
  const btn = new Fake('button')
  const quiet = new Fake('div', { 'aria-hidden': 'true', tabindex: '0' })
  root.kids.push(dot, btn, quiet)
  const release = holdBack(root as unknown as Element)
  assert.equal(dot.getAttribute('tabindex'), '-1')
  assert.equal(dot.getAttribute('aria-hidden'), 'true')
  assert.equal(btn.getAttribute('tabindex'), '-1')
  assert.equal(root.hasAttribute('inert'), false, '지도 전체에 inert를 걸지 않는다(끌기·확대를 막지 않는다)')
  release()
  assert.equal(dot.getAttribute('tabindex'), '0')
  assert.equal(dot.hasAttribute('aria-hidden'), false)
  assert.equal(btn.hasAttribute('tabindex'), false)
  assert.equal(quiet.getAttribute('aria-hidden'), 'true', '원래 숨겨져 있던 것은 그대로')
  assert.equal(quiet.getAttribute('tabindex'), '0')
  assert.equal(dot.hasAttribute('data-held-tab'), false)
})
