import { COMPLAINT_MODE, type ComplaintMode } from './config'

// 접수 방식(링크/모의) 선택을 이 기기에 기억한다. 새로고침·재접속해도 고른 값이 남는다.
// 앱 첫 로드 때 지우는 키 목록(resetOnce.ts)에는 넣지 않는다.
export const COMPLAINT_MODE_KEY = 'wheelmap.complaintMode'

type Store = Pick<Storage, 'getItem' | 'setItem'>

export function loadComplaintMode(store?: Store): ComplaintMode {
  try {
    const v = (store ?? localStorage).getItem(COMPLAINT_MODE_KEY)
    return v === 'link' || v === 'mock' ? v : COMPLAINT_MODE
  } catch {
    return COMPLAINT_MODE
  }
}

export function saveComplaintMode(m: ComplaintMode, store?: Store): void {
  try {
    ;(store ?? localStorage).setItem(COMPLAINT_MODE_KEY, m)
  } catch {
    /* 저장 실패는 무시 */
  }
}
