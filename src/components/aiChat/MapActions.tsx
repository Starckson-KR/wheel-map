import Icon from '../Icon'
import { actionTarget, sheetLayout } from '../../lib/aiSearch/chat'
import { leaveChat } from '../../lib/aiSearch/leave'
import type { ActionTarget, AnswerAction } from '../../lib/aiSearch/chatTypes'

// 지도 시트의 바로 하기: 앞의 두 개는 두 칸 타일, 전화는 그 아래 한 줄, 나머지는 그 아래 줄.
// 길찾기는 화면을 옮기지 않고 같은 시트가 이어 받는다(대화는 남는다). 나머지는 대화를 닫고 간다.
export default function MapActions({ actions, onRoute }: { actions: AnswerAction[]; onRoute: (to: string | null) => void }) {
  const { tiles, calls, rest } = sheetLayout(actions)
  if (!tiles.length && !calls.length) return null
  const press = (a: AnswerAction, t: ActionTarget) => {
    if (a.id === 'route') onRoute(a.to ?? null)
    else if (t.hash) leaveChat(t.hash)
  }
  return (
    <div className="ms-act">
      {tiles.length > 0 && (
        <div className={'mf-tiles' + (tiles.length === 1 ? ' mf-tiles-1' : '')}>
          {tiles.map((a, i) => {
            const t = actionTarget(a)
            return (
              <button key={t.key} type="button" className={'mf-tile' + (i === 0 ? ' on' : '')} onClick={() => press(a, t)}>
                <Icon name={t.icon} size={20} />
                <span>{a.id === 'route' && a.to ? `${a.to}까지 길찾기` : t.label}</span>
              </button>
            )
          })}
        </div>
      )}
      {calls.map((a) => {
        const t = actionTarget(a)
        return (
          <a key={t.href} className="mf-line" href={t.href}>
            <Icon name={t.icon} size={18} />
            <span>{t.label}</span>
          </a>
        )
      })}
      {rest.map((a) => {
        const t = actionTarget(a)
        return (
          <button key={t.key} type="button" className="mf-line" onClick={() => press(a, t)}>
            <Icon name={t.icon} size={18} />
            <span>{t.label}</span>
          </button>
        )
      })}
    </div>
  )
}
