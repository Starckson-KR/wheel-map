import Icon from '../Icon'
import { go } from '../../lib/nav'
import { actionTarget, shownActions } from '../../lib/aiSearch/chat'
import { leaveChat } from '../../lib/aiSearch/leave'
import type { AnswerAction } from '../../lib/aiSearch/chatTypes'

// 바로 하기: 전화(primary)는 한 줄 전체 진한 버튼, 나머지는 2칸 연한 버튼. 홀수로 남는 마지막 것은 한 줄 전체.
export default function ActionButtons({ actions: all }: { actions: AnswerAction[] }) {
  const actions = shownActions(all)
  if (!actions.length) return null
  const targets = actions.map(actionTarget)
  const weak = targets.filter((t) => !t.primary)
  const lastOdd = weak.length % 2 === 1 ? weak[weak.length - 1] : null
  return (
    <div className="ac-act">
      {targets.map((t) => {
        const cls = 'ac-btn' + (t.primary ? '' : ' ac-btn-weak') + (t.primary || t === lastOdd ? ' ac-wide' : '')
        const inner = (
          <>
            <Icon name={t.icon} size={20} />
            <span>{t.label}</span>
          </>
        )
        return t.href ? (
          <a key={t.key} className={cls} href={t.href}>{inner}</a>
        ) : (
          <button key={t.key} type="button" className={cls} onClick={() => {
            if (!t.hash) return
            // 길찾기 열기만 대화를 지도 시트로 잇는다. 나머지는 대화를 닫고 간다.
            if (t.key === 'route') go(t.hash)
            else leaveChat(t.hash)
          }}>{inner}</button>
        )
      })}
    </div>
  )
}
