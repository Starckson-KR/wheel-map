import Icon from '../Icon'
import { quickTargetsWith } from '../../lib/aiSearch/quickPath'
import { leaveChat } from '../../lib/aiSearch/leave'
import '../../styles/quickpath.css'

// 「급할 때 바로」: 질문 낱말만 보고 그 턴 맨 위에 띄우는 바로 하기 버튼(AI 0건). 아래에는 원래 답이 이어진다.
export default function QuickCards({ question, emergency }: { question: string; emergency?: boolean }) {
  const items = quickTargetsWith(question, emergency ? ['emergency'] : [])
  if (!items.length) return null
  return (
    <div className="qp" role="group" aria-label="바로 하기">
      {items.map((t) => {
        const cls = 'qp-btn ' + (t.tone === 'alert' ? 'qp-alert' : 'qp-normal')
        const inner = (
          <>
            <Icon name={t.icon} size={22} />
            <span>{t.label}</span>
          </>
        )
        return t.href ? (
          <a key={t.kind} className={cls} href={t.href}>{inner}</a>
        ) : (
          <button key={t.kind} type="button" className={cls} onClick={() => t.hash && leaveChat(t.hash)}>{inner}</button>
        )
      })}
    </div>
  )
}
