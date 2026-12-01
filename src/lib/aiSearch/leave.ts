import { go } from '../nav'
import { closeChat } from './chatStore'
import { sheetActions } from './mapSheet'

// 대화 안의 버튼으로 다른 화면에 가기: 대화(홈 전체 화면·지도 시트)를 닫고 이동한다.
// 닫지 않으면 홈 탭으로 돌아왔을 때 지난 대화가 다시 화면을 덮는다. (길찾기 열기는 지도 시트로 대화를 잇고, 전화는 앱 밖이라 이걸 쓰지 않는다)
export function leaveChat(hash: string, navigate: (to: string) => void = go, close: () => void = closeChat, reset: () => void = sheetActions.reset) {
  close()
  reset()
  navigate(hash)
}
