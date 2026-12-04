import { useReports } from '../lib/reportStore'
import { BADGE_TEXT } from '../lib/demoLarge'

// 시연용 모의 연동·가상 데이터 표시: 모의 접수 모드에서는 홈·내 정보·행정 화면에 계속 보인다.
// onMap: 지도 화면은 두 표시를 모두 보이지 않는다(저장 오류 알림만 남김, 제보 안내에는 모의 연동 문구가 따로 있다).
// 첫 화면에 늘 쓰이므로 시연 도구(DemoTools, 따로 내려받음)와 파일을 나눴다.
export function MockStrip({ onMap = false }: { onMap?: boolean } = {}) {
  const mode = useReports((s) => s.complaintMode)
  const storageError = useReports((s) => s.storageError)
  const hasLarge = useReports((s) => s.reports.some((r) => r.demoSet === 'large'))
  return (
    <>
      {hasLarge && !onMap && (
        <div className="mock-strip mock-strip-large" role="note">
          {BADGE_TEXT}
        </div>
      )}
      {mode === 'mock' && !onMap && (
        <div className="mock-strip" role="note">
          시연용 모의 연동 · 실제 접수는 되지 않아요
        </div>
      )}
      {storageError && (
        <div className="rf-notice" role="alert">
          {storageError}
        </div>
      )}
    </>
  )
}
