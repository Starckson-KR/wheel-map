import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Icon from '../Icon'
import { FAIL_TEXT, splitLead } from '../../lib/aiSearch/chat'
import { typedCount } from '../../lib/aiSearch/lead'
import { prefersCalm } from '../../lib/viewPrefs'
import { m } from 'motion/react'
import type { AnswerAction, FlowTurn, Turn } from '../../lib/aiSearch/chatTypes'
import type { ChatMotion } from '../../lib/aiSearch/chatMotion'
import ActionButtons from './ActionButtons'
import AppResultView from './AppResultView'
import QuickCards from './QuickCards'
import { quickTargetsWith } from '../../lib/aiSearch/quickPath'
import SourceCards from './SourceCards'

const LEAD_MAX = 60

type Props = {
  turn: Turn
  last: boolean // 마지막 턴에서만 「다시 묻기」를 보인다
  busy: boolean
  onPick: (text: string) => void // 칩으로 고른 질문(분류를 건너뛰고 바로 묻는다)
  onRetry: () => void
  onHelp: () => void
  onFlow?: (from: FlowTurn, next: string, label: string) => void // 질문 흐름의 선택지·칩(AI 없이 다음 칸으로)
  onOther?: (question: string) => void // 「다른 걸 찾아요」: 흐름을 건너뛰고 엔진으로
}

// 내 말풍선의 모서리(첫 화면의 예시 줄·입력칸에서 날아올 때 모서리가 찌그러지지 않게 값으로 준다. aichat.css의 .ac-me와 같다)
const BUBBLE = { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 4, borderBottomLeftRadius: 18 }

// 대화의 한 턴: 내 질문 말풍선 + 상태에 따른 답
// mo: 움직임 값(chatMotion). flyKey가 있으면 첫 화면에서 같은 이름을 가진 것(예시 줄·윗면 입력칸)이 이 말풍선으로 날아오고, 없으면 바닥 입력칸 쪽에서 올라온다.
export default function ChatTurnView({ turn, last, busy, onPick, onRetry, onHelp, onFlow, onOther, mo, flyKey }: Props & { mo: ChatMotion; flyKey?: string }) {
  return (
    <div className="ac-turn">
      {mo.fly && flyKey ? (
        <m.p className="ac-me" layoutId={flyKey} layoutDependency={flyKey} initial={false} transition={mo.fly} style={BUBBLE}>
          <span className="sr-only">내 질문 </span>
          <m.span layout layoutDependency={flyKey} className="ac-me-t">{turn.q}</m.span>
        </m.p>
      ) : (
        <m.p className="ac-me" {...mo.rise}>
          <span className="sr-only">내 질문 </span>
          {turn.q}
        </m.p>
      )}
      <m.div className="ac-reply" {...mo.reply}>
        <Reply turn={turn} last={last} busy={busy} onPick={onPick} onRetry={onRetry} onHelp={onHelp} onFlow={onFlow} onOther={onOther} />
      </m.div>
    </div>
  )
}

/** renderActions·onRoute: 지도 시트에서 바로 하기 버튼을 다르게 놓고, 길찾기를 화면 이동 없이 이어 받는다 */
export function Reply(props: Props & { onRoute?: (to: string | null, from: string | null) => void; renderActions?: (actions: AnswerAction[]) => ReactNode }) {
  // 「급할 때 바로」 카드는 분류·답과 상관없이 질문 낱말만 보고 맨 위에 둔다. 아래에 원래 답이 이어진다.
  // 맨 위 빨간 카드에 이미 있는 119·112 전화는 아래 바로 하기 버튼에서 빼 같은 버튼이 두 번 나오지 않게 한다.
  const tel = new Set(quickTargetsWith(props.turn.q, props.turn.flow?.emergency ? ['emergency'] : []).flatMap((t) => (t.href ? [t.href] : [])))
  const draw = props.renderActions ?? ((a: AnswerAction[]) => <ActionButtons actions={a} />)
  const renderActions = tel.size ? (a: AnswerAction[]) => draw(a.filter((x) => !(x.id === 'call' && tel.has('tel:' + x.phone.replace(/\D/g, ''))))) : draw
  return (
    <>
      <QuickCards question={props.turn.q} emergency={props.turn.flow?.emergency} />
      <ReplyBody {...props} renderActions={renderActions} />
    </>
  )
}

function ReplyBody({ turn, last, busy, onPick, onRetry, onHelp, onFlow, onOther, onRoute, renderActions = (a) => <ActionButtons actions={a} /> }: Props & { onRoute?: (to: string | null, from: string | null) => void; renderActions?: (actions: AnswerAction[]) => ReactNode }) {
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

  if (turn.flow) return <FlowBody flow={turn.flow} busy={busy} onFlow={onFlow} onOther={onOther} renderActions={renderActions} />

  if (turn.app) {
    return (
      <>
        {turn.lead && <LeadText lead={turn.lead} />}
        <div className="ac-ai ac-ai-app">
          <AppResultView result={turn.app} onHelp={onHelp} onRoute={onRoute} />
        </div>
      </>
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

// 카드 앞 AI 한마디: 받은 시각(at)부터 흐른 시간으로 글자가 써지듯 보인다. 남은 글은 같은 자리에 보이지 않게 두어 카드가 밀리지 않고,
// 다시 그려져도(지도 시트) 이미 다 보인 글은 다시 치지 않는다. 화면 읽기에는 전체 글을 한 번만 준다. 「움직임 줄이기」면 바로 전체.
const TYPE_MS = 28
function LeadText({ lead }: { lead: { text: string; at: number } }) {
  const len = lead.text.length
  const [calm] = useState(() => prefersCalm())
  const count = () => (calm ? len : typedCount(len, Date.now() - lead.at, TYPE_MS))
  const [n, setN] = useState(count)
  useEffect(() => {
    if (n >= len) return
    const t = setTimeout(() => setN(count()), TYPE_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, len])
  return (
    <div className="ac-ai">
      <p className="ac-text">
        <span className="sr-only">{lead.text}</span>
        <span aria-hidden="true">
          {lead.text.slice(0, n)}
          {n < len && <span className="ac-caret" style={{ marginRight: -4 }} />}
          <span style={{ visibility: 'hidden' }}>{lead.text.slice(n)}</span>
        </span>
      </p>
    </div>
  )
}

// 미리 만든 질문 흐름의 한 칸. 꼬리 질문은 엔진 되묻기(clarify)와 같은 모양, 답은 엔진 답과 같은 출처 카드·바로 하기 버튼이다.
// 아래에는 늘 「다른 걸 찾아요」(원래 질문을 엔진으로)를 둔다.
const OTHER = '다른 걸 찾아요'
function FlowBody({ flow, busy, onFlow, onOther, renderActions }: { flow: FlowTurn; busy: boolean; onFlow?: Props['onFlow']; onOther?: Props['onOther']; renderActions: (actions: AnswerAction[]) => ReactNode }) {
  const v = flow.view
  const other = (
    <button type="button" className="ac-chip ac-chip-line" disabled={busy} onClick={() => onOther?.(flow.root)}>{OTHER}</button>
  )
  if (v.kind === 'ask') {
    return (
      <div className="ac-ai">
        <p>
          <strong className="ac-strong">{v.question}</strong>
        </p>
        <div className="ac-chips">
          {v.options.map((o) => (
            <button key={o.next + o.label} type="button" className="ac-chip ac-chip-pri" disabled={busy} onClick={() => onFlow?.(flow, o.next, o.label)}>{o.label}</button>
          ))}
          {other}
        </div>
      </div>
    )
  }
  const [lead, rest] = splitLead(v.answer)
  const bold = lead.length <= LEAD_MAX
  return (
    <>
      {v.answer && (
        <div className="ac-ai">
          <p className="ac-text">
            {bold && <strong className="ac-strong">{lead}</strong>}
            <Rest text={bold ? rest : v.answer} />
          </p>
        </div>
      )}
      <SourceCards sources={v.sources} />
      {renderActions(v.actions)}
      <ul className="ac-bubs" aria-label="이어 묻기">
        {v.chips.map((c) => (
          <li key={c.next}>
            <button type="button" className="ac-bub" disabled={busy} onClick={() => onFlow?.(flow, c.next, c.label)}>{c.label}</button>
          </li>
        ))}
        <li>
          <button type="button" className="ac-bub" disabled={busy} onClick={() => onOther?.(flow.root)}>{OTHER}</button>
        </li>
      </ul>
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
