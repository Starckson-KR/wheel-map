import { stripId } from '../lib/display'
import { DEMO_PAIRS, type DemoPair } from '../lib/routing/provider.ts'
import Icon from './Icon'

/** 추천 경로(저장된 시연 경로): 「출발 → 도착」 한 줄. 내 위치가 아니라 정해 둔 출발지라는 걸 줄 자체로 알 수 있게 한다 */
export default function RecommendList({ onPair }: { onPair: (p: DemoPair) => void }) {
  return (
    <ul className="ps-list" aria-label="추천 경로">
      {DEMO_PAIRS.map((p) => (
        <li key={p.id}>
          <button type="button" className="ps-row ps-ic" aria-label={`${stripId(p.fromName)}에서 ${stripId(p.toName)}까지`} onClick={() => onPair(p)}>
            <i aria-hidden="true"><Icon name="route" size={18} /></i>
            <span className="ps-two">
              <span className="ps-name">{stripId(p.fromName)} → {stripId(p.toName)}</span>
            </span>
            <span className="lr-chev" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}
