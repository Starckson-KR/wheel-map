// 해시 라우팅 도우미: #/(홈) #/map #/report #/me #/alerts, 기존 #/verify #/admin
export type PageId = 'home' | 'map' | 'report' | 'me' | 'alerts' | 'verify' | 'admin'
export type Route = { page: PageId; query: string }

export function parseHash(hash: string): Route {
  const [p, q = ''] = hash.replace(/^#/, '').split('?')
  const seg = p.replace(/^\/+/, '').split('/')[0]
  const page: PageId = (['map', 'report', 'me', 'alerts', 'verify', 'admin'] as const).find((x) => x === seg) ?? 'home'
  return { page, query: q }
}

// 제보 작성을 닫은 뒤 주소에 남은 go=report(와 r)를 지운 주소. 지울 게 없으면 null(주소를 건드리지 않는다)
export function withoutReportGo(hash: string): string | null {
  const [path, q = ''] = hash.split('?')
  const params = new URLSearchParams(q)
  if (params.get('go') !== 'report') return null
  params.delete('go')
  params.delete('r')
  const rest = params.toString()
  return rest ? `${path}?${rest}` : path
}

/** 주소만 바꾸고 기록은 늘리지 않는다(뒤로 가기가 어긋나지 않게 replace) */
export function dropReportGo() {
  const next = withoutReportGo(location.hash)
  if (next !== null) history.replaceState(history.state, '', location.pathname + location.search + next)
}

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
