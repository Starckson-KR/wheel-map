// 문의 글 속 전화번호를 걸 수 있는 번호와 그 밖의 글자로 나눈다(글은 그대로, 번호만 tel 링크가 된다).
// 대상: 02-123-4567·062-410-6382·010-1234-5678, 1577-1000 같은 대표번호, 「국번 없이 129」 같은 특수번호.
export type TelPart = { text: string; tel?: string }

const RE = /(?<![\d-])(국번\s*없이\s*(\d{3,4})|0\d{1,2}-\d{3,4}-\d{4}|1\d{3}-\d{4})(?![\d-])/g

export function telParts(text: string): TelPart[] {
  const out: TelPart[] = []
  let last = 0
  for (const m of text.matchAll(RE)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    out.push({ text: m[1], tel: (m[2] ?? m[1]).replace(/\D/g, '') })
    last = m.index + m[1].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** 눌러서 걸 주소. 숫자만 남긴다. */
export const telUri = (tel: string) => `tel:${tel}`
