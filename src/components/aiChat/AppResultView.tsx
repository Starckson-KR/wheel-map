import Icon from '../Icon'
import { leaveChat } from '../../lib/aiSearch/leave'
import { targetFor } from '../../lib/aiSearch/intents'
import type { MovableIntent, Slots } from '../../lib/aiSearch/intents'
import type { Topic } from '../../lib/aiSearch/knowledge'
import type { AppResult } from '../../lib/aiSearch/chatTypes'
import { WeatherAnswer } from '../WeatherBits'

// 앱 기능으로 답한 결과의 안쪽 내용. 홈 결과 카드와 대화 말풍선이 같이 쓴다(바깥 틀은 부르는 쪽이 그린다).
const SLOT_NAME = { type: '종류', place: '장소', from: '출발', to: '도착' } as const
type ShownSlot = keyof typeof SLOT_NAME

const TOPIC_LABEL: Record<Topic, string> = {
  benefit: '혜택·행사',
  toilet: '장애인화장실',
  facility: '편의시설',
  voucher: '상품권 가맹점',
  bus: '버스 정류장',
  agency: '담당 기관',
  howto: '제보·이용 방법',
}

/** onRoute: 길찾기를 화면 이동 없이 이어 받을 때(지도 시트) */
export default function AppResultView({ result, onHelp, onRoute }: { result: AppResult; onHelp: () => void; onRoute?: (to: string | null, from: string | null) => void }) {
  const { r, ans } = result

  const open = (intent: MovableIntent, question: string, slots?: Slots) => {
    if (intent === 'route' && onRoute) return onRoute(slots?.to ?? null, slots?.from ?? null)
    const t = targetFor(intent, question, slots)
    if (t.hash === null) onHelp()
    else leaveChat(t.hash)
  }

  const showAsk = !!ans && (ans.found || r.intent === 'ask')
  const isWeather = r.intent === 'weather'
  const movable = r.intent !== 'unknown' && r.intent !== 'ask' && r.intent !== 'weather' && !showAsk ? (r.intent as MovableIntent) : null
  const target = movable ? targetFor(movable, r.question, r.slots) : null
  const slots = (Object.entries(r.slots) as [ShownSlot, string][]).filter(([k, v]) => v && k in SLOT_NAME)

  return (
    <>
      {isWeather ? (
        <WeatherAnswer />
      ) : showAsk && ans ? (
        <>
          {ans.found ? (
            <>
              {ans.topic && <p className="hp-ai-lead">{TOPIC_LABEL[ans.topic]}</p>}
              <ul className="hp-ai-answers" aria-label="찾은 내용">
                {ans.cards.map((c) => (
                  <li key={c.id} className="hp-ai-ans">
                    <p className="hp-ai-what">{c.title}</p>
                    <p className="hp-ai-slots">{c.answer}</p>
                    {c.meta && <p className="hp-ai-src">{c.meta}</p>}
                    <p className="hp-ai-src">
                      출처 {c.sourceUrl ? <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">{c.source}</a> : c.source}
                    </p>
                  </li>
                ))}
              </ul>
              {ans.total > ans.cards.length && <p className="hp-ai-slots">{ans.total - ans.cards.length}개 더 있어요</p>}
            </>
          ) : (
            <>
              <p className="hp-ai-what">앱 자료에서 찾지 못했어요</p>
              <p className="hp-ai-slots">{ans.go.length ? '아래 화면에서 직접 찾아볼 수 있어요.' : '이 중에 찾는 게 있나요?'}</p>
            </>
          )}
          <ul className="hp-ai-cands">
            {ans.go.map((g) => (
              <li key={g.hash}>
                <button type="button" onClick={() => leaveChat(g.hash)}>
                  <span>{g.label}</span>
                  <Icon name="chev" size={16} />
                </button>
              </li>
            ))}
            {!ans.found &&
              !ans.go.length &&
              r.candidates.map((c) => (
                <li key={c}>
                  <button type="button" onClick={() => open(c, r.question)}>
                    <span>{targetFor(c).label}</span>
                    <Icon name="chev" size={16} />
                  </button>
                </li>
              ))}
          </ul>
        </>
      ) : movable && target ? (
        <>
          <p className="hp-ai-lead">이렇게 이해했어요</p>
          <p className="hp-ai-what">{target.label}</p>
          {target.note && <p className="hp-ai-slots">{target.note}</p>}
          {!target.note && slots.length > 0 && (
            <p className="hp-ai-slots">
              {slots.map(([k, v]) => `${SLOT_NAME[k]} ${v}`).join(' · ')}
            </p>
          )}
          <button type="button" className="rf-primary hp-ai-go" onClick={() => open(movable, r.question, r.slots)}>
            {target.hash === null ? '안내 보기' : '이동하기'} <Icon name="chev" size={18} />
          </button>
        </>
      ) : (
        <>
          <p className="hp-ai-what">잘 모르겠어요</p>
          <p className="hp-ai-slots">이 중에 찾는 게 있나요?</p>
          <ul className="hp-ai-cands">
            {r.candidates.map((c) => (
              <li key={c}>
                <button type="button" onClick={() => open(c, r.question)}>
                  <span>{targetFor(c).label}</span>
                  <Icon name="chev" size={16} />
                </button>
              </li>
            ))}
          </ul>
          <p className="hp-ai-slots">다른 말로 물어봐 주세요.</p>
        </>
      )}
    </>
  )
}
