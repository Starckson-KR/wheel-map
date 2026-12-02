import type { AppResult } from './chatTypes'

// 앱 카드로 끝난 답 아래의 꼬리 질문 칩. 카드 종류별 고정 표(엔진이 만든 글이 아니라서 지어낸 사실이 들어가지 않는다).
// 칩을 누르면 그 문장을 분류부터 거쳐 다시 묻는다(앱 자료가 답하는 칩이므로). 문장은 앱 자료가 실제로 거를 수 있는 낱말만 쓴다:
// 화장실은 「24시」·「기저귀」(knowledge.ts searchToilets), 편의시설·가맹점은 「휠체어로 갈 수 있는」(출입 조건).
const MAX = 3

export function appFollowups(app: AppResult, asked: string): string[] {
  const { r, ans } = app
  if (r.intent === 'weather') return []
  const out: string[] = []
  const query = (r.slots.query ?? '').trim()
  const kind = ans?.found ? ans.topic : null

  if (kind === 'toilet') {
    out.push('24시간 여는 화장실', '기저귀 교환대 있는 화장실', '가는 길 알려줘요')
  } else if (kind === 'facility') {
    if (query) out.push(`휠체어로 갈 수 있는 ${query}`)
    out.push('가는 길 알려줘요')
  } else if (kind === 'voucher') {
    if (query) out.push(`휠체어로 들어갈 수 있는 ${query} 가맹점`)
    out.push('가는 길 알려줘요')
  } else if (kind === 'bus') {
    out.push('저상버스 도착 시간 알려줘요', '정류장까지 가는 길 알려줘요')
  } else if (r.intent === 'route') {
    out.push('가는 길에 장애인 화장실 있나요')
  }
  const same = (a: string, b: string) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '')
  return out.filter((t) => !same(t, asked)).slice(0, MAX)
}
