import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Icon from '../Icon'
import { FAIL_TEXT, splitLead } from '../../lib/aiSearch/chat'
import type { AnswerAction, Turn } from '../../lib/aiSearch/chatTypes'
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

/** renderActions·onRoute: 지도 시트에서 바로 하기 버튼을 다르게 놓고, 길찾기를 화면 이동 없이 이어 받는다 */
export function Reply({ turn, last, busy, onPick, onRetry, onHelp, onRoute, renderActions = (a) => <ActionButtons actions={a} /> }: Props & { onRoute?: (to: string | null, from: string | null) => void; renderActions?: (actions: AnswerAction[]) => ReactNode }) {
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
          {f.sub && (
            <>
              <br />
              {f.sub}
            </>
          )}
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
        <AppResultView result={turn.app} onHelp={onHelp} onRoute={onRoute} />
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
            {bold && <strong className="ac-strong">{lead}</strong>}
            <Rest text={bold ? rest : whole} />
          </p>
        </div>
        <SourceCards sources={f.sources} />
        {renderActions(f.actions)}
      </>
    )
  }

  // not_found(되묻기 내용이 빠진 clarify도 여기로 온다)
  return (
    <>
      <div className="ac-ai">
        <p>
          <strong className="ac-strong">공공 사이트에서 답을 찾지 못했어요.</strong>
        </p>
      </div>
      {renderActions(f.actions)}
    </>
  )
}

// 답의 나머지 문장: 기본 2줄까지만 보이고, 넘치면 「더 보기」로 펼친다(답이 다 끝난 뒤에만 쓰이므로 글자가 흘러나오는 중에는 닿지 않는다)
function Rest({ text }: { text: string }) {
  const body = text.replace(/^\s+/, '')
  const [open, setOpen] = useState(false)
  const [over, setOver] = useState(false)
  const el = useRef<HTMLSpanElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const n = el.current
    if (!n || open) return
    const measure = () => setOver(n.scrollHeight - n.clientHeight > 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(n)
    return () => ro.disconnect()
  }, [body, open])
  if (!body) return null
  return (
    <>
      <span id={id} ref={el} tabIndex={-1} className={'ac-rest' + (open ? '' : ' ac-clamp')}>{body}</span>
      {over && !open && (
        <button
          type="button"
          className="ac-more"
          aria-expanded={false}
          aria-controls={id}
          onClick={() => {
            setOpen(true)
            requestAnimationFrame(() => el.current?.focus({ preventScroll: true }))
          }}
        >
          더 보기
        </button>
      )}
    </>
  )
}
