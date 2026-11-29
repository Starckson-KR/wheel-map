import type { Env } from './types'

// AI 답변(유료) 하루 상한: D1에 한국 시간(UTC+9) 날짜별로 센다. 인스턴스가 바뀌어도 0으로 돌아가지 않는다.
export const DEFAULT_ANSWER_DAILY_CAP = 100

export const kstDay = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10)

export const answerDailyCap = (env: Env) => {
  const n = Number(env.ANSWER_DAILY_CAP)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_ANSWER_DAILY_CAP
}

// 모델을 부르기 직전에만 부른다. 원자적으로 1 올리고, 상한 안이면 true. D1이 없거나 오류가 나면 false(거절).
export async function takeAnswerSlot(env: Env, nowMs: number): Promise<boolean> {
  if (!env.DB) return false
  try {
    const row = await env.DB.prepare('INSERT INTO answer_daily (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n')
      .bind(kstDay(nowMs))
      .first<{ n: number }>()
    return !!row && typeof row.n === 'number' && row.n <= answerDailyCap(env)
  } catch {
    return false
  }
}
