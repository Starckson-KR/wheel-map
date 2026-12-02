import { FAIL_TEXT } from './chat'
import type { Turn } from './chatTypes'

// 화면 읽기 프로그램에 알릴 한 줄. 답이 흘러나오는 동안은 비워 두고(글자마다 읽히지 않게), 끝나거나 실패했을 때 한 번만 채운다.
export function liveMessage(last: Turn | undefined): string {
  if (!last || last.phase === 'working') return ''
  if (last.phase === 'failed') {
    const f = FAIL_TEXT[last.fail ?? 'error']
    return f.sub ? `${f.title} ${f.sub}` : f.title
  }
  if (last.app) return '결과가 나왔어요.'
  if (last.flow) return last.flow.view.kind === 'ask' ? `${last.flow.view.question} 아래에서 골라 주세요.` : last.flow.view.answer || '결과가 나왔어요.'
  const f = last.final
  if (!f) return ''
  if (f.kind === 'clarify' && f.clarify) {
    return f.clarify.options.length > 0 ? `${f.clarify.question} 아래에서 고르거나 직접 적어 주세요.` : f.clarify.question
  }
  if (f.kind === 'out_of_scope') return '이건 제가 답하기 어려워요.'
  if (f.kind === 'answer') return f.answer || last.text
  return '공공 사이트에서 답을 찾지 못했어요.'
}

// 알림 한 번의 이름표: 같은 턴의 같은 내용이면 같은 이름표라서, 상태가 두 번 바뀌어도(시트 접기·펴기, 재렌더) 다시 알리지 않는다.
export function liveKey(last: Turn | undefined): string {
  const msg = liveMessage(last)
  return last && msg ? `${last.id}:${msg}` : ''
}
