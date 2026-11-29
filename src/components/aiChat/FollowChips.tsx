// 이어 묻기: 답 아래에서 바로 고르는 다음 질문(오른쪽 정렬)
export default function FollowChips({ items, disabled, onPick }: { items: string[]; disabled?: boolean; onPick: (text: string) => void }) {
  if (!items.length) return null
  return (
    <ul className="ac-next" aria-label="이어 묻기">
      {items.map((t) => (
        <li key={t}>
          <button type="button" className="ac-chip ac-chip-next" disabled={disabled} onClick={() => onPick(t)}>{t}</button>
        </li>
      ))}
    </ul>
  )
}
