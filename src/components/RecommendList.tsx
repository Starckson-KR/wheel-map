import { stripId } from '../lib/display'
import { DEMO_PAIRS, type DemoPair } from '../lib/routing/provider.ts'
import Icon from './Icon'

/** 추천 경로(저장된 시연 경로): 도착지를 크게, 출발지를 작게 */
export default function RecommendList({ onPair }: { onPair: (p: DemoPair) => void }) {
  return (
    <ul className="ps-list" aria-label="추천 경로">
      {DEMO_PAIRS.map((p) => (
        <li key={p.id}>
          <button type="button" className="ps-row ps-ic" onClick={() => onPair(p)}>
            <i aria-hidden="true"><Icon name="route" size={18} /></i>
            <span className="ps-two">
              <span className="ps-name">{stripId(p.toName)}</span>
              <span className="ps-addr">{stripId(p.fromName)}에서</span>
            </span>
            <span className="lr-chev" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}
