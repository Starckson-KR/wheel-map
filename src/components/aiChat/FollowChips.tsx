// 이어 묻기: 답 아래에서 바로 고르는 다음 질문.
// bubble이면 대화 흐름 안(답 카드 바로 아래)에 놓는 파란 점선 말풍선(오른쪽 정렬, 시안 followchips-1202 #5). 아니면 지도 시트 바닥의 가로 칩 줄.
export default function FollowChips({ items, disabled, onPick, bubble }: { items: string[]; disabled?: boolean; onPick: (text: string) => void; bubble?: boolean }) {
  if (!items.length) return null
  return (
    <ul className={bubble ? 'ac-bubs' : 'ac-next'} aria-label="이어 묻기">
      {items.map((t) => (
        <li key={t}>
          <button type="button" className={bubble ? 'ac-bub' : 'ac-chip ac-chip-next'} disabled={disabled} onClick={() => onPick(t)}>{t}</button>
        </li>
      ))}
    </ul>
  )
}
