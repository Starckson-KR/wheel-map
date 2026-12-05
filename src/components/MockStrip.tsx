import { useReports } from '../lib/reportStore'

// 저장 오류 알림만 보여 준다. 12/5: 「시연용 가상 데이터」·「시연용 모의 연동」 띠는 사용자 지시로 지웠다.
// 이름은 쓰는 곳(홈·제보 탭·지도·행정 화면)을 덜 바꾸려고 그대로 둔다. onMap도 예전 호출을 위해 받기만 한다.
export function MockStrip(_props: { onMap?: boolean } = {}) {
  const storageError = useReports((s) => s.storageError)
  if (!storageError) return null
  return (
    <div className="rf-notice" role="alert">
      {storageError}
    </div>
  )
}
