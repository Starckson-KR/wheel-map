// 지도 위 대화 시트가 펼쳐진 동안 뒤 지도의 점·버튼이 키보드 Tab과 화면 읽기에 잡히지 않게 한다.
// inert를 지도 전체에 걸면 끌기·확대도 막히므로, 눈에 보이는 점은 그대로 두고 Tab 순서(tabindex -1)와 화면 읽기(aria-hidden)에서만 뺀다.
// 지도가 점을 새로 만들어도 따라가고(MutationObserver), 해제하면 원래 값으로 돌린다.
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]'
const TAB = 'data-held-tab' // 원래 tabindex(없었으면 'none')
const ARIA = 'data-held-aria' // 우리가 aria-hidden을 달았으면 '1'

type El = Element

function hold(el: El) {
  if (el.hasAttribute(TAB)) return
  el.setAttribute(TAB, el.getAttribute('tabindex') ?? 'none')
  el.setAttribute('tabindex', '-1')
  if (!el.hasAttribute('aria-hidden')) {
    el.setAttribute('aria-hidden', 'true')
    el.setAttribute(ARIA, '1')
  }
}

function holdAll(node: El) {
  if (node.matches?.(FOCUSABLE)) hold(node)
  node.querySelectorAll?.(FOCUSABLE).forEach(hold)
}

export function holdBack(root: El): () => void {
  root.querySelectorAll(FOCUSABLE).forEach(hold)
  let ob: MutationObserver | null = null
  if (typeof MutationObserver !== 'undefined') {
    ob = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes') {
          const t = m.target as El
          // 지도가 held 요소의 tabindex를 다시 켜면 그 값을 원래 값으로 기억하고 다시 뺀다
          if (t.hasAttribute(TAB) && t.getAttribute('tabindex') !== '-1') {
            t.setAttribute(TAB, t.getAttribute('tabindex') ?? 'none')
            t.setAttribute('tabindex', '-1')
          }
        } else {
          m.addedNodes.forEach((n) => n.nodeType === 1 && holdAll(n as El))
        }
      }
    })
    ob.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['tabindex'] })
  }
  return () => {
    ob?.disconnect()
    root.querySelectorAll(`[${TAB}]`).forEach((el) => {
      const was = el.getAttribute(TAB)
      if (was === 'none') el.removeAttribute('tabindex')
      else if (was !== null) el.setAttribute('tabindex', was)
      if (el.getAttribute(ARIA) === '1') el.removeAttribute('aria-hidden')
      el.removeAttribute(TAB)
      el.removeAttribute(ARIA)
    })
  }
}
