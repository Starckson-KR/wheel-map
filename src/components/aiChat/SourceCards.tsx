import type { AnswerSource } from '../../lib/aiSearch/chatTypes'

// 출처: 사이트 이름 + 도메인. 누르면 새 창으로 그 글이 열린다.
export default function SourceCards({ sources }: { sources: AnswerSource[] }) {
  if (!sources.length) return null
  return (
    <ul className="ac-src" aria-label="출처">
      {sources.map((s) => (
        <li key={s.url}>
          <a href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`${s.name} ${s.domain} 새 창`}>
            <span className="ac-src-n">{s.name}</span>
            <span className="ac-src-d">{s.domain}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}
