// 해시 라우팅 도우미: #/(홈) #/map #/report #/me #/alerts, 기존 #/verify #/admin
export type PageId = 'home' | 'map' | 'report' | 'me' | 'alerts' | 'verify' | 'admin'
export type Route = { page: PageId; query: string }

export function parseHash(hash: string): Route {
  const [p, q = ''] = hash.replace(/^#/, '').split('?')
  const seg = p.replace(/^\/+/, '').split('/')[0]
  const page: PageId = (['map', 'report', 'me', 'alerts', 'verify', 'admin'] as const).find((x) => x === seg) ?? 'home'
  return { page, query: q }
}

function withoutGo(hash: string, go: string, keys: string[]): string | null {
  const [path, q = ''] = hash.split('?')
  const params = new URLSearchParams(q)
  if (params.get('go') !== go) return null
  for (const k of ['go', ...keys]) params.delete(k)
  const rest = params.toString()
  return rest ? `${path}?${rest}` : path
}

// 제보 작성을 닫은 뒤 주소에 남은 go=report(와 r)를 지운 주소. 지울 게 없으면 null(주소를 건드리지 않는다)
export const withoutReportGo = (hash: string): string | null => withoutGo(hash, 'report', ['r'])
// 길찾기를 닫고 처음으로 돌아온 뒤 주소에 남은 go=route와 장소 말. 새로고침해도 닫은 길찾기가 다시 열리지 않고, 같은 길찾기를 또 눌러도 열린다
export const withoutRouteGo = (hash: string): string | null => withoutGo(hash, 'route', ['to', 'from', 'mode'])

/** 주소만 바꾸고 기록은 늘리지 않는다(뒤로 가기가 어긋나지 않게 replace) */
const swapHash = (next: string | null) => {
  if (next !== null) history.replaceState(history.state, '', location.pathname + location.search + next)
}
export const dropReportGo = () => swapHash(withoutReportGo(location.hash))
export const dropRouteGo = () => swapHash(withoutRouteGo(location.hash))

export const go = (to: string) => {
  location.hash = to
}

export const TO = {
  home: '#/',
  map: '#/map',
  route: '#/map?go=route',
  bus: '#/map?go=route&mode=bus',
  progress: '#/map?go=progress',
  newReport: '#/map?go=report',
  report: '#/report',
  agency: '#/report?section=agency',
  me: '#/me',
  meSection: (id: 'ranking' | 'challenge') => `#/me?section=${id}`,
  alerts: '#/alerts',
  benefits: '#/alerts?section=benefits',
  admin: '#/admin',
  openReport: (id: string) => `#/map?report=${encodeURIComponent(id)}`,
}
