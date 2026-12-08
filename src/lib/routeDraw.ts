// 8 길찾기 경로선이 그려지듯 이어지는 효과(발표용 연출)의 계산. 카카오 Polyline은 stroke-dashoffset을 만질 수 없어
// 같은 선의 좌표를 앞에서부터 조금씩 늘려 다시 넣는다(setPath). 지도를 움직이거나 확대해도 선이 지도에 붙어 있다.
export type Pt = [number, number]

/** 경로선이 다 그려지는 시간(ms)과 그리기 전 기다림(ms, 지도가 경로에 맞춰 움직인 뒤 시작) */
export const ROUTE_DRAW_MS = 1200
export const ROUTE_DRAW_DELAY_MS = 300

/** 점마다 출발점부터의 누적 길이(좌표 단위). 길이 비율만 쓰므로 미터로 바꾸지 않는다. */
export function cumLen(path: Pt[]): number[] {
  const out = [0]
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]))
  return out
}

/** 누적 길이 dist까지의 앞부분: 온전히 지난 점의 수(n)와, 그다음 구간 안의 끝점(tip, 딱 점 위면 null) */
export function headAt(path: Pt[], cum: number[], dist: number): { n: number; tip: Pt | null } {
  if (path.length === 0) return { n: 0, tip: null }
  const total = cum[cum.length - 1]
  if (dist >= total) return { n: path.length, tip: null }
  if (dist <= 0) return { n: 1, tip: null }
  let i = 1
  while (i < cum.length && cum[i] <= dist) i++
  const seg = cum[i] - cum[i - 1]
  const t = seg > 0 ? (dist - cum[i - 1]) / seg : 0
  return { n: i, tip: t > 0 ? [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t] : null }
}

/** 천천히 시작해 천천히 멈추는 진행 곡선(0~1) */
export const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)
