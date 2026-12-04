import { LOCK_FAILS, LOCK_MS, SESSION_DAYS, NAME_DELAY_BASE_MS, NAME_DELAY_MAX_MS, NAME_FREE_FAILS, NAME_HARD_DEV, NAME_HARD_USER, NAME_WINDOW_MS, TRUST_MS, hashPin, nameKey, normalizeName, randomHex, safeEqual, sha256Hex, validPin } from './auth.ts'
import type { Throttle } from './auth.ts'
import { mergeReport, neighborConfirm } from './merge.ts'
import { MAX_PREFS_BYTES, cleanPrefs } from './prefs.ts'
import { notify } from './notify.ts'
import type { NotifyDeps } from './notify.ts'
import type { D1Db, Env } from './types'

// 간편 계정·개인 설정·공유 제보·사진 엔드포인트. 로그에는 이름·PIN·토큰·IP를 남기지 않는다(console.log를 쓰지 않는다).
export const MAX_REPORT_BYTES = 64 * 1024
export const MAX_PHOTO_BYTES = 400 * 1024
export const MAX_AUTH_BYTES = 1024
export const DEFAULT_WRITE_LIMIT = 300
export const DEFAULT_SIGNUP_LIMIT = 20 // IP당 10분 가입 시도 상한(환경변수 SIGNUP_LIMIT이 양수면 그 값. 발표 모드에서 올린다)
export const signupLimit = (env: Env) => (Number(env.SIGNUP_LIMIT) > 0 ? Math.floor(Number(env.SIGNUP_LIMIT)) : DEFAULT_SIGNUP_LIMIT)
const PAGE = 200
const MAX_DELETED = 2000
const MAX_IDS = 20000

export type Deps = { now?: () => number; sleep?: (ms: number) => Promise<void> } & NotifyDeps

export const isAccountPath = (p: string) => p.startsWith('/auth/') || p === '/prefs' || p === '/reports' || p.startsWith('/reports/') || p.startsWith('/photos/')

export function reply(body: unknown, status: number, origin: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': origin, vary: 'Origin', ...extra },
  })
}
export const fail = (status: number, code: string, message: string, origin: string) => reply({ ok: false, code, message }, status, origin)

async function readBody(request: Request, max: number): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; res: 'too_large' | 'bad' }> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > max) return { ok: false, res: 'too_large' }
  let buf: ArrayBuffer
  try {
    buf = await request.arrayBuffer()
  } catch {
    return { ok: false, res: 'bad' }
  }
  if (buf.byteLength > max) return { ok: false, res: 'too_large' }
  return { ok: true, bytes: new Uint8Array(buf) }
}
export async function readJson(request: Request, max: number): Promise<{ ok: true; value: unknown } | { ok: false; res: 'too_large' | 'bad' }> {
  const b = await readBody(request, max)
  if (!b.ok) return b
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(b.bytes)) }
  } catch {
    return { ok: false, res: 'bad' }
  }
}

// ---- 실패 횟수 ----
export async function getThrottle(db: D1Db, key: string): Promise<Throttle | null> {
  const r = await db.prepare('SELECT fails, window_start AS windowStart, locked_until AS lockedUntil FROM throttle WHERE key = ?').bind(key).first<Throttle>()
  return r ?? null
}
export async function putThrottle(db: D1Db, key: string, t: Throttle) {
  await db
    .prepare('INSERT INTO throttle(key, fails, window_start, locked_until) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET fails=excluded.fails, window_start=excluded.window_start, locked_until=excluded.locked_until')
    .bind(key, t.fails, t.windowStart, t.lockedUntil)
    .run()
}
// 시도 횟수를 SQL 한 문장으로 올리고 올린 뒤의 값을 돌려받는다(읽고-나서-쓰기 경쟁 없음).
// lockAt > 0이면 횟수가 lockAt에 닿을 때 LOCK_MS 동안 잠금 시각을 건다(이미 잠겨 있으면 늘리지 않는다). 0이면 잠그지 않는다.
const SAME_WINDOW_EXPIRED = '(?2 - window_start > ?3 OR (locked_until > 0 AND locked_until <= ?2))'
export async function bumpThrottle(db: D1Db, key: string, now: number, windowMs: number, lockAt: number): Promise<Throttle> {
  const r = await db
    .prepare(
      `INSERT INTO throttle(key, fails, window_start, locked_until) VALUES(?1, 1, ?2, CASE WHEN ?4 > 0 AND 1 >= ?4 THEN ?2 + ?5 ELSE 0 END)
       ON CONFLICT(key) DO UPDATE SET
         fails = CASE WHEN ${SAME_WINDOW_EXPIRED} THEN 1 ELSE fails + 1 END,
         window_start = CASE WHEN ${SAME_WINDOW_EXPIRED} THEN ?2 ELSE window_start END,
         locked_until = CASE WHEN ${SAME_WINDOW_EXPIRED} THEN (CASE WHEN ?4 > 0 AND 1 >= ?4 THEN ?2 + ?5 ELSE 0 END)
                            WHEN locked_until > ?2 THEN locked_until
                            WHEN ?4 > 0 AND fails + 1 >= ?4 THEN ?2 + ?5
                            ELSE locked_until END
       RETURNING fails, window_start AS windowStart, locked_until AS lockedUntil`,
    )
    .bind(key, now, windowMs, lockAt, LOCK_MS)
    .first<Throttle>()
  return r as Throttle
}
// 가입 시도 상한 등: 올리면서 한도에 닿았는지 바로 알려 준다.
async function recordFailure(db: D1Db, key: string, now: number, limit: number): Promise<Throttle> {
  return bumpThrottle(db, key, now, LOCK_MS, limit)
}

// 잘못된 퍼센트 부호면 null(예외 대신 400으로 답하려고)
const safeDecode = (s: string): string | null => {
  try {
    return decodeURIComponent(s)
  } catch {
    return null
  }
}

// ---- 세션 ----
async function newSession(db: D1Db, userId: string, now: number): Promise<string> {
  const token = randomHex(32)
  await db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?,?,?)').bind(await sha256Hex(token), userId, now + SESSION_DAYS * 86400000).run()
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run()
  // 오래된 제한 기록·쓰기 횟수도 함께 정리(throttle은 하루 지나고 잠금이 풀린 것, write_quota는 7일 지난 날짜)
  await db.prepare('DELETE FROM throttle WHERE window_start < ? AND locked_until < ?').bind(now - 86400000, now).run()
  await db.prepare('DELETE FROM write_quota WHERE day < ?').bind(new Date(now - 7 * 86400000).toISOString().slice(0, 10)).run()
  return token
}
export type AuthedUser = { id: string; name: string; role: string }
export const isDev = (u: { role?: string } | null | undefined) => u?.role === 'dev'
export async function authenticate(db: D1Db, request: Request, now: number): Promise<{ user: AuthedUser; tokenHash: string } | null> {
  const h = request.headers.get('authorization') ?? ''
  const m = /^Bearer ([0-9a-f]{64})$/.exec(h)
  if (!m) return null
  const tokenHash = await sha256Hex(m[1])
  const row = await db
    .prepare('SELECT u.id AS id, u.name AS name, u.role AS role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(tokenHash, now)
    .first<AuthedUser>()
  return row ? { user: row, tokenHash } : null
}

// 개발자(role='dev') 계정은 하루 쓰기 횟수 제한을 받지 않는다.
async function takeQuota(db: D1Db, user: AuthedUser, now: number, limit: number): Promise<boolean> {
  if (isDev(user)) return true
  const userId = user.id
  const day = new Date(now).toISOString().slice(0, 10)
  const r = await db
    .prepare('INSERT INTO write_quota(user_id, day, n) VALUES(?,?,1) ON CONFLICT(user_id, day) DO UPDATE SET n = n + 1 RETURNING n')
    .bind(userId, day)
    .first<{ n: number }>()
  return (r?.n ?? 1) <= limit
}

const AUTH_FAIL_MSG = '이름 또는 비밀번호가 맞지 않아요.'
const LOCKED_MSG = '잠시 후에 다시 시도해 주세요. (10분 뒤에 풀려요)'
const NAME_LOCKED_MSG = '이 이름으로 시도가 너무 많아요. 평소 쓰던 기기로 해 보시거나 내일 다시 해 주세요.'

async function handleAuth(request: Request, env: Env, db: D1Db, path: string, origin: string, now: number, deps: Deps = {}): Promise<Response> {
  if (path === '/auth/me') {
    if (request.method !== 'GET') return fail(405, 'method_not_allowed', '허용되지 않는 요청이에요.', origin)
    const a = await authenticate(db, request, now)
    if (!a) return fail(401, 'unauthorized', '다시 로그인해 주세요.', origin)
    return reply({ ok: true, user: { id: a.user.id, name: a.user.name, role: a.user.role } }, 200, origin)
  }
  if (path === '/auth/logout') {
    if (request.method !== 'POST') return fail(405, 'method_not_allowed', '허용되지 않는 요청이에요.', origin)
    const a = await authenticate(db, request, now)
    if (a) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(a.tokenHash).run()
    return reply({ ok: true }, 200, origin)
  }
  if (path !== '/auth/signup' && path !== '/auth/login') return fail(404, 'not_found', '없는 주소예요.', origin)
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', '허용되지 않는 요청이에요.', origin)

  const body = await readJson(request, MAX_AUTH_BYTES)
  if (!body.ok) return fail(body.res === 'too_large' ? 413 : 400, 'bad_input', '요청 형식이 올바르지 않아요.', origin)
  const b = (body.value ?? {}) as { name?: unknown; pin?: unknown }
  const name = normalizeName(b.name)
  if (!name || !validPin(b.pin)) return fail(400, 'bad_input', '이름은 한글·영문·숫자·공백 1~10자, 비밀번호는 숫자 4자리예요.', origin)
  const pin = b.pin
  const nk = nameKey(name)
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const kPair = await sha256Hex(`pair|${nk}|${ip}`)
  const kName = await sha256Hex(`name|${nk}`)
  const kTrust = await sha256Hex(`trust|${nk}|${ip}`)

  if (path === '/auth/signup') {
    const kIp = await sha256Hex(`signup|${ip}`)
    const t = await recordFailure(db, kIp, now, signupLimit(env))
    if (t.lockedUntil > now) return fail(429, 'locked', '가입 시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.', origin)
    const exists = await db.prepare('SELECT 1 AS x FROM users WHERE name_key = ?').bind(nk).first()
    if (exists) return fail(409, 'taken', '이미 쓰고 있는 이름이에요. 다른 이름으로 해 주세요.', origin)
    const id = `u_${randomHex(6)}`
    const salt = randomHex(16)
    const pinHash = await hashPin(pin, salt)
    try {
      await db.prepare('INSERT INTO users(id, name, name_key, pin_hash, salt, created_at) VALUES(?,?,?,?,?,?)').bind(id, name, nk, pinHash, salt, now).run()
    } catch {
      return fail(409, 'taken', '이미 쓰고 있는 이름이에요. 다른 이름으로 해 주세요.', origin)
    }
    const token = await newSession(db, id, now)
    return reply({ ok: true, token, user: { id, name } }, 200, origin)
  }

  // 로그인. 비밀번호 해시를 계산하기 전에 시도 횟수부터 한 문장으로 올리고, 돌려받은 값으로 막을지 정한다.
  //  - 「이름+IP」: LOCK_FAILS번째 시도까지는 확인하고, 그 뒤는 잠금(10분). 실제 이용 차단은 이것뿐이다.
  //  - 「이름 전체」: 하루 창. NAME_FREE_FAILS까지는 그대로, 넘으면 시도마다 지연이 두 배씩 길어지고, 상한을 넘으면 확인 없이 막는다.
  //    단, 이 이름으로 이미 로그인에 성공했던 IP(믿는 IP)에서 온 시도는 지연·상한을 받지 않아 남이 대신 소진시켜도 본인은 들어온다.
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const pair = await bumpThrottle(db, kPair, now, LOCK_MS, LOCK_FAILS)
  if (pair.lockedUntil > now && pair.fails > LOCK_FAILS) return fail(429, 'locked', LOCKED_MSG, origin)
  const nameTry = await bumpThrottle(db, kName, now, NAME_WINDOW_MS, 0)
  const user = await db.prepare('SELECT id, name, role, pin_hash AS pinHash, salt FROM users WHERE name_key = ?').bind(nk).first<{ id: string; name: string; role: string; pinHash: string; salt: string }>()
  const trusted = !!(await db.prepare('SELECT 1 AS x FROM throttle WHERE key = ? AND locked_until > ?').bind(kTrust, now).first())
  if (!trusted) {
    const hard = user?.role === 'dev' ? NAME_HARD_DEV : NAME_HARD_USER
    if (nameTry.fails > hard) return fail(429, 'locked', NAME_LOCKED_MSG, origin)
    if (nameTry.fails > NAME_FREE_FAILS) await sleep(Math.min(NAME_DELAY_BASE_MS * 2 ** (nameTry.fails - NAME_FREE_FAILS - 1), NAME_DELAY_MAX_MS))
  }
  // 이름이 없어도 같은 시간만큼 해시 계산을 해서, 응답 시간으로 이름 존재 여부를 알 수 없게 한다.
  const computed = await hashPin(pin, user?.salt ?? '0'.repeat(32))
  if (!user || !safeEqual(computed, user.pinHash)) {
    if (pair.lockedUntil > now) return fail(429, 'locked', LOCKED_MSG, origin)
    return fail(401, 'invalid', AUTH_FAIL_MSG, origin)
  }
  await db.prepare('DELETE FROM throttle WHERE key = ?').bind(kPair).run()
  await db.prepare('UPDATE throttle SET fails = MAX(fails - 1, 0) WHERE key = ?').bind(kName).run() // 성공한 시도는 이름 전체 횟수에서 뺀다
  await db.prepare('INSERT INTO throttle(key, fails, window_start, locked_until) VALUES(?,0,?,?) ON CONFLICT(key) DO UPDATE SET window_start=excluded.window_start, locked_until=excluded.locked_until').bind(kTrust, now, now + TRUST_MS).run()
  const token = await newSession(db, user.id, now)
  void env
  return reply({ ok: true, token, user: { id: user.id, name: user.name, role: user.role } }, 200, origin)
}

// ---- 개인 설정(본인만) ----
async function handlePrefs(request: Request, env: Env, db: D1Db, user: AuthedUser, origin: string, now: number, deps: Deps): Promise<Response> {
  if (request.method === 'GET') {
    const row = await db.prepare('SELECT data, updated_at AS updatedAt FROM prefs WHERE user_id = ?').bind(user.id).first<{ data: string; updatedAt: number }>()
    // ?since=<updatedAt>: 그 뒤로 바뀐 게 없으면 내용 없이 unchanged만 돌려준다(실시간 확인용)
    const sinceRaw = new URL(request.url).searchParams.get('since')
    if (sinceRaw !== null && row && Number(sinceRaw) >= row.updatedAt) return reply({ ok: true, unchanged: true, updatedAt: row.updatedAt }, 200, origin)
    return reply({ ok: true, data: row ? JSON.parse(row.data) : null, updatedAt: row?.updatedAt ?? 0 }, 200, origin)
  }
  if (request.method !== 'PUT') return fail(405, 'method_not_allowed', '허용되지 않는 요청이에요.', origin)
  const body = await readJson(request, MAX_PREFS_BYTES)
  if (!body.ok) return fail(body.res === 'too_large' ? 413 : 400, body.res === 'too_large' ? 'too_large' : 'bad_input', '설정 형식이 올바르지 않아요.', origin)
  const incoming = cleanPrefs((body.value as { data?: unknown } | null)?.data)
  if (!incoming) return fail(400, 'bad_input', '설정 형식이 올바르지 않아요.', origin)
  if (!(await takeQuota(db, user, now, writeLimit(env)))) return fail(429, 'quota', '오늘 저장 횟수를 다 썼어요. 내일 다시 해 주세요.', origin)
  const row = await db.prepare('SELECT data FROM prefs WHERE user_id = ?').bind(user.id).first<{ data: string }>()
  const cur: Record<string, string> = row ? JSON.parse(row.data) : {}
  for (const [k, v] of Object.entries(incoming)) {
    if (v === null) delete cur[k]
    else cur[k] = v
  }
  const text = JSON.stringify(cur)
  if (new TextEncoder().encode(text).length > MAX_PREFS_BYTES) return fail(413, 'too_large', '설정이 너무 커요.', origin)
  await db.prepare('INSERT INTO prefs(user_id, data, updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').bind(user.id, text, now).run()
  // 접속 지역 동의를 거두면(yes가 아닌 값·지우기) 저장된 지역을 바로 지운다.
  if ('wheelmap.cityConsent' in incoming && incoming['wheelmap.cityConsent'] !== 'yes') {
    for (const t of ['visits', 'user_devices']) await db.prepare(`UPDATE ${t} SET city = NULL, region_code = NULL, country = NULL WHERE user_id = ?`).bind(user.id).run()
  }
  await notify(env, deps, 'prefs', user.id) // 같은 계정의 다른 기기에만
  return reply({ ok: true, data: cur, updatedAt: now }, 200, origin)
}

const writeLimit = (env: Env) => (Number(env.DAILY_WRITE_LIMIT) > 0 ? Number(env.DAILY_WRITE_LIMIT) : DEFAULT_WRITE_LIMIT)

// ---- 공유 제보 ----
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
export function validateReport(v: unknown, id: string): string | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return '제보 형식이 올바르지 않아요.'
  const r = v as Record<string, unknown>
  if (r.id !== id) return '제보 id가 주소와 달라요.'
  if (r.demo || r.demoSet) return '시연 데이터는 서버에 올리지 않아요.'
  if (typeof r.userId !== 'string' || typeof r.createdAt !== 'string') return '제보 형식이 올바르지 않아요.'
  if (typeof r.lat !== 'number' || typeof r.lng !== 'number' || !Number.isFinite(r.lat) || !Number.isFinite(r.lng)) return '위치가 올바르지 않아요.'
  if (r.lat < 33 || r.lat > 39 || r.lng < 124 || r.lng > 132) return '위치가 올바르지 않아요.' // 한국 범위 밖
  if (typeof r.type !== 'string' || typeof r.status !== 'string') return '제보 형식이 올바르지 않아요.'
  if (!Array.isArray(r.history) || r.history.length > 300) return '기록 형식이 올바르지 않아요.'
  if (!Array.isArray(r.photos) || r.photos.length > 20 || r.photos.some((p) => typeof p !== 'string' || p.length > 100)) return '사진 목록이 올바르지 않아요.'
  if (typeof r.verification !== 'object' || r.verification === null) return '검증 정보가 올바르지 않아요.'
  // 장소: 없거나 짧은 글. 「기타」는 「기타: 직접 입력한 글(30자 이하)」 꼴만 받는다.
  if (r.locationKind !== undefined) {
    const k = r.locationKind
    if (typeof k !== 'string' || [...k].length > 60 || /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/.test(k)) return '장소 정보가 올바르지 않아요.'
    if (k.startsWith('기타') && !/^기타(: \S[^\n]{0,29})?$/u.test(k)) return '장소 정보가 올바르지 않아요.'
  }
  return null
}

async function handleReports(request: Request, env: Env, db: D1Db, user: AuthedUser, path: string, origin: string, now: number, deps: Deps): Promise<Response> {
  if (path === '/reports') {
    if (request.method !== 'GET') return fail(405, 'method_not_allowed', '허용되지 않는 요청이에요.', origin)
    // 서버에 있는 제보 id 전체(삭제 표시가 생기기 전에 지워진 제보를 기기에서 한 번 맞춰 지울 때 쓴다)
    if (new URL(request.url).searchParams.get('ids') === '1') {
      const { results: all } = await db.prepare('SELECT id FROM reports ORDER BY id LIMIT ?').bind(MAX_IDS + 1).all<{ id: string }>()
      if (all.length > MAX_IDS) return reply({ ok: true, serverTime: now, complete: false, ids: [] }, 200, origin)
      return reply({ ok: true, serverTime: now, complete: true, ids: all.map((x) => x.id) }, 200, origin)
    }
    const since = Number(new URL(request.url).searchParams.get('since') ?? '0')
    const s = Number.isFinite(since) && since > 0 ? since : 0
    const { results } = await db.prepare('SELECT data, updated_at AS updatedAt FROM reports WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?').bind(s, PAGE + 1).all<{ data: string; updatedAt: number }>()
    const more = results.length > PAGE
    const page = more ? results.slice(0, PAGE) : results
    // 그 시각 뒤에 지워진 제보 id(삭제 표시). 쪽을 나눠 받는 중이면 이번 쪽의 마지막 시각까지만 보내고, 마지막 쪽에서 나머지를 보낸다.
    const upTo = more ? page[page.length - 1].updatedAt : Number.MAX_SAFE_INTEGER
    const dels = await db.prepare('SELECT id FROM report_deletions WHERE deleted_at > ? AND deleted_at <= ? ORDER BY deleted_at ASC LIMIT ?').bind(s, upTo, MAX_DELETED).all<{ id: string }>()
    // 이름표(users)는 요청할 때(names=1)만 보낸다. 3~5초마다 받는 확인에서 users 전체를 읽으면 D1 읽기 한도를 낭비한다.
    const wantNames = new URL(request.url).searchParams.get('names') === '1'
    const users = wantNames ? (await db.prepare('SELECT id, name FROM users').all<{ id: string; name: string }>()).results : []
    // 내 설정이 바뀐 시각: 같은 요청에 실어 보내, 다른 기기에서 바꾼 설정을 따로 묻지 않고도 알아챈다.
    const pr = await db.prepare('SELECT updated_at AS updatedAt FROM prefs WHERE user_id = ?').bind(user.id).first<{ updatedAt: number }>()
    return reply(
      {
        ok: true,
        serverTime: now,
        prefsAt: pr?.updatedAt ?? 0,
        cursor: page.length > 0 ? page[page.length - 1].updatedAt : s,
        more,
        reports: page.map((r) => JSON.parse(r.data)),
        deleted: dels.results.map((d) => d.id),
        ...(wantNames ? { users: Object.fromEntries(users.map((u) => [u.id, u.name])) } : {}),
      },
      200,
      origin,
    )
  }
  const id = safeDecode(path.slice('/reports/'.length))
  if (id === null || !ID_RE.test(id)) return fail(400, 'bad_input', '제보 id가 올바르지 않아요.', origin)
  if (request.method !== 'PUT') return fail(405, 'method_not_allowed', '허용되지 않는 요청이에요.', origin)
  const body = await readJson(request, MAX_REPORT_BYTES)
  if (!body.ok) return fail(body.res === 'too_large' ? 413 : 400, body.res === 'too_large' ? 'too_large' : 'bad_input', body.res === 'too_large' ? '제보가 너무 커요(64KB 이하).' : '제보 형식이 올바르지 않아요.', origin)
  const err = validateReport(body.value, id)
  if (err) return fail(400, 'bad_input', err, origin)
  const incoming = body.value as Record<string, unknown>
  const row = await db.prepare('SELECT data FROM reports WHERE id = ?').bind(id).first<{ data: string }>()
  if (!row) {
    // 관리자가 지운 제보를 오래 쉬었던 기기가 다시 올려 되살리지 못하게 한다
    const gone = await db.prepare('SELECT 1 AS x FROM report_deletions WHERE id = ?').bind(id).first()
    if (gone) return fail(410, 'gone', '이미 지워진 제보예요.', origin)
  }
  if (!row && incoming.userId !== user.id) return fail(400, 'bad_input', '내 계정으로 만든 제보만 새로 올릴 수 있어요.', origin)
  // 이미 있는 제보는 작성자(와 개발자 계정)만 고칠 수 있다. 그 밖의 계정은 이웃 확인(본인 투표 하나)만 합쳐진다.
  const existing = row ? (JSON.parse(row.data) as Record<string, unknown>) : null
  const full = !existing || existing.userId === user.id || isDev(user)
  const merged = full ? mergeReport(existing, incoming) : neighborConfirm(existing, incoming, user.id)
  const text = JSON.stringify(merged)
  if (new TextEncoder().encode(text).length > MAX_REPORT_BYTES) return fail(413, 'too_large', '제보가 너무 커요(64KB 이하).', origin)
  // 이웃 확인으로 바뀐 게 없으면 저장도 알림도 횟수 차감도 하지 않고 서버 값을 돌려준다.
  if (!full && merged === existing) return reply({ ok: true, report: merged, serverTime: now, restricted: true }, 200, origin)
  if (!(await takeQuota(db, user, now, writeLimit(env)))) return fail(429, 'quota', '오늘 저장 횟수를 다 썼어요. 내일 다시 해 주세요.', origin)
  await db
    .prepare('INSERT INTO reports(id, author_id, data, updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at')
    .bind(id, user.id, text, now)
    .run()
  await notify(env, deps, 'reports') // 로그인해 연결된 모든 기기에
  return reply({ ok: true, report: merged, serverTime: now, ...(full ? {} : { restricted: true }) }, 200, origin)
}

// ---- 사진 ----
const PHOTO_ID_RE = /^[A-Za-z0-9_:.-]{1,100}$/
const MIMES = ['image/jpeg', 'image/png', 'image/webp']
function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
function fromBase64(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

async function handlePhotos(request: Request, env: Env, db: D1Db, user: AuthedUser, path: string, origin: string, now: number): Promise<Response> {
  const id = safeDecode(path.slice('/photos/'.length))
  if (id === null || !PHOTO_ID_RE.test(id)) return fail(400, 'bad_input', '사진 id가 올바르지 않아요.', origin)
  if (request.method === 'GET') {
    const row = await db.prepare('SELECT mime, data FROM photos WHERE id = ?').bind(id).first<{ mime: string; data: string }>()
    if (!row) return fail(404, 'not_found', '사진이 없어요.', origin)
    return new Response(fromBase64(row.data).buffer as ArrayBuffer, { status: 200, headers: { 'content-type': row.mime, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600', 'access-control-allow-origin': origin, vary: 'Origin' } })
  }
  if (request.method !== 'PUT') return fail(405, 'method_not_allowed', '허용되지 않는 요청이에요.', origin)
  const mime = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!MIMES.includes(mime)) return fail(400, 'bad_input', '사진 형식이 올바르지 않아요.', origin)
  const body = await readBody(request, MAX_PHOTO_BYTES)
  if (!body.ok) return fail(body.res === 'too_large' ? 413 : 400, body.res === 'too_large' ? 'too_large' : 'bad_input', body.res === 'too_large' ? '사진이 너무 커요(400KB 이하).' : '사진을 읽지 못했어요.', origin)
  if (body.bytes.length === 0) return fail(400, 'bad_input', '사진이 비어 있어요.', origin)
  const owner = await db.prepare('SELECT owner_id AS ownerId FROM photos WHERE id = ?').bind(id).first<{ ownerId: string }>()
  if (owner && owner.ownerId !== user.id) return fail(403, 'forbidden', '다른 사람이 올린 사진은 바꿀 수 없어요.', origin)
  if (!(await takeQuota(db, user, now, writeLimit(env)))) return fail(429, 'quota', '오늘 저장 횟수를 다 썼어요. 내일 다시 해 주세요.', origin)
  await db
    .prepare('INSERT INTO photos(id, owner_id, mime, data, created_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET mime=excluded.mime, data=excluded.data')
    .bind(id, user.id, mime, toBase64(body.bytes), now)
    .run()
  return reply({ ok: true }, 200, origin)
}

// 계정 경로 진입점(출처 확인과 OPTIONS는 index.ts에서 이미 끝났다).
export async function handleAccount(request: Request, env: Env, origin: string, deps: Deps = {}): Promise<Response> {
  const db = env.DB
  if (!db) return fail(503, 'not_configured', '계정 저장소가 아직 연결되지 않았어요.', origin)
  const now = (deps.now ?? Date.now)()
  const path = new URL(request.url).pathname
  try {
    if (path.startsWith('/auth/')) return await handleAuth(request, env, db, path, origin, now, deps)
    const a = await authenticate(db, request, now)
    if (!a) return fail(401, 'unauthorized', '다시 로그인해 주세요.', origin)
    if (path === '/prefs') return await handlePrefs(request, env, db, a.user, origin, now, deps)
    if (path === '/reports' || path.startsWith('/reports/')) return await handleReports(request, env, db, a.user, path, origin, now, deps)
    return await handlePhotos(request, env, db, a.user, path, origin, now)
  } catch {
    console.log('wheelmap-ai error: account_internal') // 오류 종류만 남긴다
    return fail(500, 'server_error', '서버에 문제가 생겼어요. 잠시 뒤에 다시 해 주세요.', origin)
  }
}
