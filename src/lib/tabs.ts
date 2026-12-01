// 하단 탭(모바일)·위쪽 내비(PC)의 순서와 주소. 화면 전환 방향(TAB_ORDER)도 이 순서를 따른다.
import { parseHash, TO, type PageId } from './nav'

export type TabItem = { page: PageId; to: string; label: string; icon: string; fab?: boolean }

// 가운데는 큰 원형 [제보] 버튼(fab). 누르면 제보 화면이 열린다.
export const TAB_ITEMS: readonly TabItem[] = [
  { page: 'home', to: TO.home, label: '홈', icon: 'home' },
  { page: 'map', to: TO.map, label: '동행지도', icon: 'map' },
  { page: 'report', to: TO.report, label: '제보', icon: 'plus', fab: true },
  { page: 'alerts', to: TO.alerts, label: '혜택알림', icon: 'bell' },
  { page: 'me', to: TO.me, label: '내 정보', icon: 'user' },
]

// 가운데 [제보] 길게 누르면 펼쳐지는 유형 부채꼴(왼쪽→오른쪽). type이 없는 항목은 「더보기」(제보 화면에서 나머지 유형 고르기).
export type FanItem = { label: string; type?: string }
export const FAN_ITEMS: readonly FanItem[] = [
  { label: '계단·턱', type: '계단·턱' },
  { label: '불법 주정차', type: '불법 주정차' },
  { label: '파손 노면', type: '파손 노면' },
  { label: '쓰레기', type: '쓰레기' },
  { label: '더보기' },
]

/** 부채꼴 항목을 골랐을 때 가는 주소: 유형을 이미 골랐으니 2단계(위치)부터 여는 제보 화면, 더보기는 유형 목록이 처음부터 보이는 제보 화면 */
export function fanTarget(item: FanItem): string {
  return item.type ? `${TO.newReport}&type=${encodeURIComponent(item.type)}&step=where` : TO.newReport
}

/** 가운데 [제보+]를 눌렀을 때 가는 주소: 「제보하기」와 같은 작성 화면. 이미 그 주소(작성을 닫고 남은 주소)면 &r=를 붙여 지도를 새로 열어 작성이 다시 시작되게 한다. */
export function reportFabTarget(currentHash: string): string {
  return TO.newReport === currentHash ? `${TO.newReport}&r=${Date.now()}` : TO.newReport
}

/** [제보+]를 누르기 전 화면(홈·제보·혜택알림·내 정보)이면 그 주소, 동행지도에서 눌렀거나 알 수 없으면 null(그 자리에 머문다) */
export function reportReturnFor(hash: string): string | null {
  const page = parseHash(hash).page
  return page === 'home' || page === 'report' || page === 'alerts' || page === 'me' ? (hash === '' ? TO.home : hash) : null
}

// [제보+]로 작성을 연 순간의 돌아갈 주소. to는 그때 이동한 주소(다른 화면으로 옮겨 가면 버린다).
let back: { to: string; from: string } | null = null
export const rememberReportReturn = (to: string, fromHash: string) => {
  const from = reportReturnFor(fromHash)
  back = from ? { to, from } : null
}
export const forgetReportReturn = (hash: string) => {
  if (back && back.to !== hash) back = null
}
/** 작성을 취소·닫을 때 돌아갈 주소(한 번만). 없으면 null */
export const takeReportReturn = (): string | null => {
  const r = back
  back = null
  return r ? r.from : null
}
