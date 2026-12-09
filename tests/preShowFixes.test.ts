import test from 'node:test'
import assert from 'node:assert/strict'
import { COMPLAINT_MODE_KEY, loadComplaintMode, saveComplaintMode } from '../src/lib/complaintModePref.ts'
import { RESET_KEYS, resetOnce } from '../src/lib/resetOnce.ts'
import { buildProgress } from '../src/lib/progress.ts'
import { canOfferSamples } from '../src/lib/samplePhotos.ts'
import type { Report } from '../src/types'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

test('접수 방식: 기본은 링크, 고른 값은 다시 불러와도 유지된다', () => {
  const s = mem()
  assert.equal(loadComplaintMode(s), 'link')
  saveComplaintMode('mock', s)
  assert.equal(loadComplaintMode(s), 'mock')
  s.setItem(COMPLAINT_MODE_KEY, '엉뚱한 값')
  assert.equal(loadComplaintMode(s), 'link')
})

test('접수 방식 키는 첫 로드 초기화(resetOnce)에서 지워지지 않는다', () => {
  assert.ok(!RESET_KEYS.includes(COMPLAINT_MODE_KEY))
  const s = mem()
  saveComplaintMode('mock', s)
  resetOnce(s, 'test-version')
  assert.equal(loadComplaintMode(s), 'mock')
})

const rep = (id: string, extra: Partial<Report> = {}) =>
  ({ id, type: '턱', status: 'verified', lat: 35.1, lng: 126.9, createdAt: '2026-12-01T00:00:00Z', photos: [], history: [], verification: {}, ...extra }) as unknown as Report
const run = (reports: Report[], plans: Parameters<typeof buildProgress>[0]['plans']) =>
  buildProgress({ reports, barriers: [], plans, now: Date.parse('2026-12-09T00:00:00Z'), periodDays: 30, placeName: () => 'x', seedName: () => 'y' })
const entry = (stage: '계획 반영' | '검토') => ({ stage, program: '', budgetItem: '', amount: null, year: 2027, memo: '', updatedAt: '2026-12-08T00:00:00Z' })

test('시민 제보를 계획에 반영하면 개선계획 반영 숫자에 잡힌다', () => {
  assert.equal(run([rep('r1')], {}).summary.planCount, 0)
  const out = run([rep('r1')], { r1: entry('계획 반영') })
  assert.equal(out.summary.planCount, 1)
  assert.equal(out.items.length, 1)
  assert.equal(out.items[0].stage, 'plan')
})

test('검토 단계나 기간 밖 제보도 계획 반영이면 계획 숫자는 기간과 무관하다', () => {
  assert.equal(run([rep('r1')], { r1: entry('검토') }).summary.planCount, 0)
  const old = rep('r2', { createdAt: '2025-01-01T00:00:00Z' })
  assert.equal(run([old], { r2: entry('계획 반영') }).summary.planCount, 1)
})

test('샘플 사진 버튼은 시연 데이터 없이도 사진 자리가 남으면 보인다', () => {
  assert.equal(canOfferSamples(0, 3), true)
  assert.equal(canOfferSamples(3, 3), false)
})
