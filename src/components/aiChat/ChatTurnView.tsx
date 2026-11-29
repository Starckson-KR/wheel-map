import Icon from '../Icon'
import { FAIL_TEXT, splitLead } from '../../lib/aiSearch/chat'
import type { Turn } from '../../lib/aiSearch/chatTypes'
import ActionButtons from './ActionButtons'
import AppResultView from './AppResultView'
import SourceCards from './SourceCards'

const LEAD_MAX = 60

type Props = {
  turn: Turn
  last: boolean // 마지막 턴에서만 「다시 묻기」를 보인다
  busy: boolean
  onPick: (text: string) => void // 칩으로 고른 질문(분류를 건너뛰고 바로 묻는다)
  onRetry: () => void
  onHelp: () => void
}

// 대화의 한 턴: 내 질문 말풍선 + 상태에 따른 답
export default function ChatTurnView({ turn, last, busy, onPick, onRetry, onHelp }: Props) {
  return (
    <div className="ac-turn">
      <p className="ac-me">
        <span className="sr-only">내 질문 </span>
        {turn.q}
      </p>
      <Reply turn={turn} last={last} busy={busy} onPick={onPick} onRetry={onRetry} onHelp={onHelp} />
    </div>
  )
}

function Reply({ turn, last, busy, onPick, onRetry, onHelp }: Props) {
  if (turn.phase === 'working') {
    return (
      <>
        {turn.steps.length > 0 && (
          <div className="ac-ai">
            <ul className="ac-steps">
              {turn.steps.map((s) => (
                <li key={s.text}>
                  {s.done ? (
                    <span className="ac-ok" aria-hidden="true"><Icon name="check" size={12} /></span>
                  ) : (
                    <span className="ac-now" aria-hidden="true"><i className="ac-dot" /></span>
                  )}
                  <span className={s.done ? undefined : 'ac-on'}>{s.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {turn.text ? (
          <div className="ac-ai">
            <p className="ac-text">
              {turn.text}
              <span className="ac-caret" aria-hidden="true" />
            </p>
            <span className="ac-sk ac-sk-a" aria-hidden="true" />
            <span className="ac-sk ac-sk-b" aria-hidden="true" />
          </div>
        ) : (
          turn.steps.length === 0 && (
            <div className="ac-ai ac-ai-wait" aria-hidden="true">
              <span className="ac-sk ac-sk-a" />
              <span className="ac-sk ac-sk-b" />
            </div>
          )
        )}
      </>
    )
  }

  if (turn.phase === 'failed') {
    const f = FAIL_TEXT[turn.fail ?? 'error']
    return (
      <div className="ac-ai">
        <p>
          <strong className="ac-strong">{f.title}</strong>
          <br />
          {f.sub}
        </p>
        {last && (
          <div className="ac-chips">
            <button type="button" className="ac-chip ac-chip-line" disabled={busy} onClick={onRetry}>다시 묻기</button>
          </div>
        )}
      </div>
    )
  }

  if (turn.app) {
    return (
      <div className="ac-ai ac-ai-app">
        <AppResultView result={turn.app} onHelp={onHelp} />
      </div>
    )
  }

  const f = turn.final
  if (!f) return null

  if (f.kind === 'clarify' && f.clarify) {
    return (
      <div className="ac-ai">
        <p>
          <strong className="ac-strong">{f.clarify.question}</strong>
          <br />
          알려 주시면 맞는 것만 찾아 드려요.
        </p>
        {f.clarify.options.length > 0 && (
          <div className="ac-chips">
            {f.clarify.options.map((o) => (
              <button key={o} type="button" className={'ac-chip ' + (o.startsWith('그냥') ? 'ac-chip-line' : 'ac-chip-pri')} disabled={busy} onClick={() => onPick(o)}>
                {o}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (f.kind === 'out_of_scope') {
    return (
      <div className="ac-ai">
        <p>
          <strong className="ac-strong">이건 제가 답하기 어려워요.</strong>
          <br />
          행정·복지·이동 같은 공공 분야만 찾아요.
        </p>
        {f.followups.length > 0 && (
          <div className="ac-chips">
            {f.followups.map((t) => (
              <button key={t} type="button" className="ac-chip ac-chip-line" disabled={busy} onClick={() => onPick(t)}>{t}</button>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (f.kind === 'answer') {
    const whole = f.answer || turn.text
    const [lead, rest] = splitLead(whole)
    // 첫 문장이 길면(문장 끝 표시가 빠진 답 등) 굵게 하지 않는다: 문단 전체가 굵어지면 읽기 어렵다
    const bold = lead.length <= LEAD_MAX
    return (
      <>
        <div className="ac-ai">
          <p className="ac-text">
            {bold ? <strong className="ac-strong">{lead}</strong> : whole}
            {bold && rest}
          </p>
        </div>
        <SourceCards sources={f.sources} />
        <ActionButtons actions={f.actions} />
      </>
    )
  }

  // not_found(되묻기 내용이 빠진 clarify도 여기로 온다)
  return (
    <>
      <div className="ac-ai">
        <p>
          <strong className="ac-strong">공공 사이트에서 답을 찾지 못했어요.</strong>
          <br />
          담당 기관에 물어보면 가장 정확해요.
        </p>
      </div>
      <ActionButtons actions={f.actions} />
    </>
  )
}
