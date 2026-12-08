import { useState } from 'react'

// 목록이 화면에 들어올 때마다(탭을 오갈 때마다) 순차로 올라오게 한다(12/8 사용자 결정: 발표 때 매번 보이게).
// 같은 화면 안에서 다시 그려지거나 스크롤로 다시 들어올 때는 반복하지 않는다(처음 그릴 때의 값만 쓴다).
export function useRiseOnce(_group: string): boolean {
  const [first] = useState(true)
  return first
}
