import type { AnswerAction, AnswerEvent, AnswerFail, AnswerFinal, AnswerKind, AnswerSource, StreamOutcome } from './chatTypes'

// 답변 엔진(POST /answer, SSE) 클라이언트. 분류용 6.5초(AI_TIMEOUT_MS)와는 따로 시간을 잡는다.
export const ANSWER_HEAD_TIMEOUT_MS = 10_000 // 응답 머리가 올 때까지
export const ANSWER_TOTAL_TIMEOUT_MS = 60_000 // 서버가 재시도까지 합쳐 55초에 스스로 끊으므로 그보다 넉넉히

// ---------- SSE 나누기 ----------
// 조각이 줄 중간·\r\n 사이에서 끊겨도, 여러 조각이 한 번에 와도 같은 결과가 나오게 한다.
export function createSseParser(onEvent: (name: string, data: string) => void): { feed(chunk: string): void; end(): void } {
  let buf = ''
  let name = ''
  let data: string[] = []
  const dispatch = () => {
    if (data.length) onEvent(name || 'message', data.join('\n'))
    name = ''
    data = []
  }
  const line = (l: string) => {
    if (l === '') return dispatch()
    if (l.startsWith(':')) return // 주석(연결 유지용)
    const i = l.indexOf(':')
    const field = i < 0 ? l : l.slice(0, i)
    let value = i < 0 ? '' : l.slice(i + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') name = value
    else if (field === 'data') data.push(value)
  }
  return {
    feed(chunk) {
      buf += chunk
      for (;;) {
        const m = /\r\n|\n|\r/.exec(buf)
        if (!m) return
        // 끝의 \r은 다음 조각의 \n과 한 쌍일 수 있어 기다린다
        if (m[0] === '\r' && m.index === buf.length - 1) return
        line(buf.slice(0, m.index))
        buf = buf.slice(m.index + m[0].length)
      }
    },
    end() {
      if (buf) line(buf.replace(/\r$/, ''))
      buf = ''
      dispatch()
    },
  }
}

// ---------- 조각 검증(서버 응답도 믿지 않고 다시 확인) ----------
const KINDS: readonly AnswerKind[] = ['answer', 'clarify', 'out_of_scope', 'not_found']
const PLAIN_ACTIONS = ['bus', 'facilities', 'report_new', 'my_reports', 'agency', 'benefits'] as const
const PHONE_RE = /^\d[\d-]{1,13}\d$/
const ROUTE_TO_RE = /^[가-힣0-9 ]{2,20}$/
const ERROR_REASONS = ['timeout', 'busy', 'upstream'] as const

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.slice(0, max) : '')

function cleanSource(v: unknown): AnswerSource | null {
  if (!isObj(v) || typeof v.url !== 'string' || typeof v.domain !== 'string') return null
  const domain = v.domain.toLowerCase()
  if (!domain) return null
  let u: URL
  try {
    u = new URL(v.url)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase()
  if (u.protocol !== 'https:' || !(host === domain || host.endsWith('.' + domain))) return null
  return { name: str(v.name, 40), domain, url: u.href, title: str(v.title, 120) }
}

function cleanAction(v: unknown): AnswerAction | null {
  if (!isObj(v) || typeof v.id !== 'string') return null
  if ((PLAIN_ACTIONS as readonly string[]).includes(v.id)) return { id: v.id as (typeof PLAIN_ACTIONS)[number] }
  if (v.id === 'route') return typeof v.to === 'string' && ROUTE_TO_RE.test(v.to) ? { id: 'route', to: v.to } : { id: 'route' }
  if (v.id === 'call') return typeof v.phone === 'string' && PHONE_RE.test(v.phone) ? { id: 'call', phone: v.phone } : null
  return null
}

function cleanList(v: unknown, maxLen: number, maxCount: number): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const x of v) {
    if (typeof x !== 'string') continue
    const s = x.trim()
    if (s && s.length <= maxLen) out.push(s)
    if (out.length >= maxCount) break
  }
  return out
}

export function verifyEvent(name: string, data: string): AnswerEvent | null {
  let j: unknown
  try {
    j = JSON.parse(data)
  } catch {
    return null
  }
  if (!isObj(j)) return null
  switch (name) {
    case 'need':
      return typeof j.text === 'string' && j.text.trim() ? { type: 'need', text: j.text.slice(0, 200) } : null
    case 'status':
      if (j.phase === 'searching') return typeof j.query === 'string' ? { type: 'status', phase: 'searching', query: j.query.slice(0, 200) } : null
      if (j.phase === 'reading') {
        if (!Array.isArray(j.sites)) return null
        const sites = j.sites
          .filter((s): s is { name: string; domain: string } => isObj(s) && typeof s.name === 'string' && typeof s.domain === 'string' && !!s.name.trim())
          .slice(0, 5)
          .map((s) => ({ name: s.name.slice(0, 40), domain: s.domain.slice(0, 100) }))
        return sites.length ? { type: 'status', phase: 'reading', sites } : null
      }
      return null
    case 'delta':
      return typeof j.text === 'string' ? { type: 'delta', text: j.text } : null
    case 'reset':
      return { type: 'reset' }
    case 'error':
      return (ERROR_REASONS as readonly unknown[]).includes(j.reason) ? { type: 'error', reason: j.reason as (typeof ERROR_REASONS)[number] } : null
    case 'done': {
      if (!(KINDS as readonly unknown[]).includes(j.kind)) return null
      let kind = j.kind as AnswerKind
      // 출처 카드는 사이트 이름과 도메인만 보여 주므로 같은 사이트는 한 번만(첫 주소) 남긴다
      const sources = (Array.isArray(j.sources) ? j.sources : [])
        .map(cleanSource)
        .filter((s): s is AnswerSource => !!s)
        .filter((s, i, all) => all.findIndex((x) => x.domain === s.domain) === i)
        .slice(0, 4)
      const actions = (Array.isArray(j.actions) ? j.actions : []).map(cleanAction).filter((a): a is AnswerAction => !!a).slice(0, 4)
      let clarify: AnswerFinal['clarify']
      if (kind === 'clarify') {
        const c = isObj(j.clarify) ? j.clarify : null
        const question = c ? str(c.question, 200).trim() : ''
        const options = c ? cleanList(c.options, 20, 4) : []
        if (question && options.length >= 2) clarify = { question, options }
        else kind = 'not_found' // 되물을 거리가 없으면 못 찾음으로 내린다
      }
      return {
        type: 'done',
        kind,
        need: str(j.need, 200),
        answer: kind === 'answer' ? str(j.answer, 4000) : '',
        sources: kind === 'answer' ? sources : [],
        actions,
        followups: cleanList(j.followups, 40, 3),
        ...(clarify ? { clarify } : {}),
        notice: str(j.notice, 300),
      }
    }
    default:
      return null
  }
}

// ---------- 호출 ----------
type StreamOpts = {
  url: string
  question: string
  history: { q: string; a: string }[]
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  headTimeoutMs?: number
  totalTimeoutMs?: number
  onOpen?: () => void
  onEvent: (e: AnswerEvent) => void
}

const OFF_ERRORS = ['not_configured', 'not_found']

// 던지지 않는다. 유료 호출이라 다시 시도하지 않는다.
export async function streamAnswer(o: StreamOpts): Promise<StreamOutcome> {
  const f = o.fetchImpl ?? fetch
  const ctl = new AbortController()
  let timedOut = false
  const abortBy = () => ctl.abort()
  if (o.signal) {
    if (o.signal.aborted) return { status: 'fail', reason: 'error' }
    o.signal.addEventListener('abort', abortBy)
  }
  const timeout = () => {
    timedOut = true
    ctl.abort()
  }
  const head = setTimeout(timeout, o.headTimeoutMs ?? ANSWER_HEAD_TIMEOUT_MS)
  const total = setTimeout(timeout, o.totalTimeoutMs ?? ANSWER_TOTAL_TIMEOUT_MS)
  const fail = (reason: AnswerFail): StreamOutcome => ({ status: 'fail', reason })
  try {
    const res = await f(o.url.replace(/\/+$/, '') + '/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: o.question, history: o.history.slice(-2) }),
      signal: ctl.signal,
    })
    clearTimeout(head)
    if (res.status === 404 || res.status === 405 || res.status === 503 || res.status === 403) return { status: 'off' }
    if (res.status === 429) return fail('limit')
    if (!res.ok) {
      let code: unknown
      try {
        code = ((await res.json()) as { error?: unknown } | null)?.error
      } catch {
        code = null
      }
      return typeof code === 'string' && OFF_ERRORS.includes(code) ? { status: 'off' } : fail('error')
    }
    if (!/text\/event-stream/i.test(res.headers.get('content-type') ?? '') || !res.body) return fail('error')

    o.onOpen?.()
    const st: { out: StreamOutcome | null } = { out: null } // 콜백 안에서 바뀌므로 객체로 둔다
    const handle = (name: string, data: string) => {
      if (st.out) return // 끝난 뒤 조각은 무시
      const e = verifyEvent(name, data)
      if (!e) return
      if (e.type === 'error') {
        st.out = fail(e.reason === 'timeout' ? 'timeout' : e.reason === 'busy' ? 'busy' : 'error')
        return
      }
      o.onEvent(e)
      if (e.type === 'done') {
        const { type: _t, ...final } = e
        st.out = { status: 'done', final }
      }
    }
    const parser = createSseParser(handle)
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    while (!st.out) {
      const { done, value } = await reader.read()
      if (done) break
      parser.feed(dec.decode(value, { stream: true }))
    }
    if (!st.out) {
      parser.feed(dec.decode())
      parser.end()
    }
    if (st.out) {
      reader.cancel().catch(() => {})
      return st.out
    }
    return fail('error') // done 없이 끝남
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return fail('offline')
    if (timedOut) return fail('timeout')
    return fail('error') // 바깥에서 끊었으면 부른 쪽이 무시한다
  } finally {
    clearTimeout(head)
    clearTimeout(total)
    o.signal?.removeEventListener('abort', abortBy)
  }
}
