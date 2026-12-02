// 질문 흐름 묶음 검사 (AI 없음, 네트워크 없음). 형식은 data/flows/SCHEMA.md 참고.
// 사용: node scripts/check_flows.mjs [--today=YYYY-MM-DD]
// 종료 코드: 0 = 통과, 1 = 문제 있음, 2 = 실행 오류
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = join(ROOT, 'data/flows')
const ACTION_IDS = ['call', 'route', 'bus', 'facilities', 'report_new', 'my_reports', 'agency', 'benefits']
const MAX_OPT_LABEL = 20
const MAX_QUESTION = 60
const MAX_NODE_LABEL = 20
const MAX_QUOTE = 260
const MAX_SENTENCES = 3
const DAYS_TIMELY = 14 // 전화·시각·요금이 든 답
const DAYS_INFO = 60 // 제도 설명

const arg = process.argv.find((a) => a.startsWith('--today='))
const today = arg ? arg.slice(8) : new Date().toISOString().slice(0, 10)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const dayNum = (s) => Date.parse(s + 'T00:00:00Z') / 86400000
const len = (s) => [...s].length

const errors = []
const err = (where, msg) => errors.push(`${where}: ${msg}`)

// ---- 출처 목록
const sitesFile = JSON.parse(readFileSync(join(DIR, 'sources.json'), 'utf8'))
const sites = sitesFile.sites
const siteOf = (url) => {
  let host
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    host = u.hostname.toLowerCase()
  } catch {
    return null
  }
  return [...sites].sort((a, b) => b.domain.length - a.domain.length).find((s) => host === s.domain || host.endsWith('.' + s.domain)) ?? null
}
for (const s of sites) if (!s.domain || !s.name || !s.agency) err('sources.json', `domain·name·agency가 모두 있어야 해요: ${JSON.stringify(s)}`)

// ---- 문장 검사
const PHONE_RE = /\d{2,4}-\d{3,4}(?:-\d{4})?/g
const digitRuns = (s) => (s.match(/\d+/g) ?? []).map((d) => String(Number(d)))
// 「062) 613-6943」처럼 지역번호 뒤에 괄호를 쓴 표기는 「062-613-6943」으로 맞춰 견준다.
const norm = (s) => s.replace(/(\d)\)\s*(\d)/g, '$1-$2').replace(/\s+/g, ' ')

function sentencesOf(text) {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean)
}
function isHaeyo(sentence) {
  const m = sentence.match(/([가-힣])[.!?]$/)
  return !!m && m[1] === '요'
}
const isTimely = (answer) => PHONE_RE.test(answer) || /\d\s*원|\d\s*시|\d:\d/.test(answer.replace(PHONE_RE, ''))
PHONE_RE.lastIndex = 0

function checkNumbers(where, answer, quotes) {
  PHONE_RE.lastIndex = 0
  const joined = norm(quotes.join(' '))
  const phones = answer.match(PHONE_RE) ?? []
  for (const p of phones) if (!joined.includes(p)) err(where, `전화번호 ${p}이(가) 출처 quote에 없어요`)
  const rest = answer.replace(PHONE_RE, ' ')
  const have = new Set(digitRuns(joined))
  for (const d of digitRuns(rest)) {
    // 2019 ↔ 「19.」처럼 연도는 뒤 두 자리로도 맞춰 본다
    const alt = d.length === 4 && d.startsWith('20') ? String(Number(d.slice(2))) : null
    if (!have.has(d) && !(alt && have.has(alt))) err(where, `답의 숫자 ${d}이(가) 출처 quote에 없어요`)
  }
}

// ---- 파일 읽기
const files = readdirSync(DIR).filter((f) => f.endsWith('.json') && f !== 'sources.json')
if (files.length === 0) {
  console.error('data/flows에 주제 JSON이 없어요')
  process.exit(2)
}
const flowIds = new Set()
const stats = []

for (const f of files) {
  let data
  try {
    data = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  } catch (e) {
    err(f, `JSON을 읽을 수 없어요: ${e.message}`)
    continue
  }
  const nodes = data.nodes ?? {}
  const flows = data.flows ?? []
  const referenced = new Set()
  if (!data.topic) err(f, 'topic이 없어요')
  if (!DATE_RE.test(data.checkedAt ?? '')) err(f, 'checkedAt 형식이 YYYY-MM-DD가 아니에요')
  if (flows.length < 6 || flows.length > 8) err(f, `질문 꼴(flows)은 6~8개여야 해요 (지금 ${flows.length})`)

  let leaves = 0
  let fbLeaves = 0

  for (const fl of flows) {
    const w = `${f} ${fl.id ?? '(id 없음)'}`
    if (!fl.id) err(w, 'id가 없어요')
    else if (flowIds.has(fl.id)) err(w, 'id가 다른 흐름과 겹쳐요')
    else flowIds.add(fl.id)
    if (!Array.isArray(fl.askForms) || fl.askForms.length < 3) err(w, 'askForms(질문 말투)는 3개 이상이어야 해요')
    else {
      const seen = new Set()
      for (const a of fl.askForms) {
        if (typeof a !== 'string' || !a.trim()) err(w, 'askForms에 빈 문장이 있어요')
        else if (seen.has(a)) err(w, `askForms가 겹쳐요: ${a}`)
        seen.add(a)
      }
    }
    if (fl.emergency !== undefined && typeof fl.emergency !== 'boolean') err(w, 'emergency는 true/false여야 해요')
    const n = fl.needs
    if (!n) {
      err(w, 'needs가 없어요')
      continue
    }
    if (typeof n.question !== 'string' || len(n.question) > MAX_QUESTION || !n.question.endsWith('?')) err(w, `needs.question은 ${MAX_QUESTION}자 이하이고 ?로 끝나야 해요`)
    else if (!isHaeyo(n.question)) err(w, `needs.question은 해요체여야 해요: ${n.question}`)
    const opts = n.options ?? []
    if (opts.length < 2 || opts.length > 4) err(w, `선택지는 2~4개여야 해요 (지금 ${opts.length})`)
    const labels = new Set()
    for (const o of opts) {
      leaves++
      if (typeof o.label !== 'string' || !o.label.trim()) err(w, '선택지 label이 비었어요')
      else {
        if (len(o.label) > MAX_OPT_LABEL) err(w, `선택지 「${o.label}」가 ${MAX_OPT_LABEL}자를 넘어요 (${len(o.label)}자)`)
        if (labels.has(o.label)) err(w, `선택지가 겹쳐요: ${o.label}`)
        labels.add(o.label)
      }
      if (!nodes[o.next]) err(w, `선택지 「${o.label}」의 next ${o.next}이(가) nodes에 없어요`)
      else {
        referenced.add(o.next)
        if (nodes[o.next].fallback === 'engine') fbLeaves++
      }
    }
  }

  for (const [id, nd] of Object.entries(nodes)) {
    const w = `${f} 노드 ${id}`
    if (flowIds.has(id)) err(w, 'id가 흐름 id와 겹쳐요')
    if (typeof nd.label !== 'string' || !nd.label.trim() || len(nd.label) > MAX_NODE_LABEL) err(w, `label은 1~${MAX_NODE_LABEL}자여야 해요`)
    const fu = nd.followups ?? []
    if (fu.length > 3) err(w, 'followups는 3개 이하여야 해요')
    for (const x of fu) {
      if (!nodes[x]) err(w, `followups ${x}이(가) nodes에 없어요`)
      else referenced.add(x)
      if (x === id) err(w, 'followups가 자기 자신이에요')
    }
    const actions = nd.actions ?? []
    for (const a of actions) {
      if (!ACTION_IDS.includes(a.id)) err(w, `앱에 없는 바로 하기 버튼 ${a.id}`)
      if (a.id === 'call' && !/^\d{2,4}-\d{3,4}(-\d{4})?$/.test(a.phone ?? '')) err(w, `call 버튼의 phone 형식이 이상해요: ${a.phone}`)
      if (a.id === 'route' && a.to !== undefined && (typeof a.to !== 'string' || !a.to.trim())) err(w, 'route의 to가 비었어요')
    }
    const isFallback = nd.fallback === 'engine'
    const isApp = nd.kind === 'app'
    if (nd.fallback !== undefined && !isFallback) err(w, 'fallback은 "engine"만 쓸 수 있어요')
    if (nd.kind !== undefined && !isApp) err(w, 'kind는 "app"만 쓸 수 있어요')
    if (isFallback && isApp) err(w, 'fallback과 kind app을 같이 쓸 수 없어요')

    if (isFallback) {
      if (nd.answer) err(w, 'fallback 칸은 answer를 비워야 해요')
      if ((nd.sources ?? []).length || actions.length) err(w, 'fallback 칸은 sources·actions도 비워야 해요')
      continue
    }
    if (isApp) {
      if (nd.answer) err(w, 'kind app 칸은 answer를 비워야 해요')
      if ((nd.sources ?? []).length) err(w, 'kind app 칸은 sources가 없어야 해요(앱 자료로 답해요)')
      const an = nd.action_needed
      if (an !== undefined && (typeof an !== 'string' || !/^[a-z][a-z0-9_]*$/.test(an))) err(w, 'action_needed는 영문 소문자·숫자·밑줄 id여야 해요')
      if (!actions.length && an === undefined) err(w, 'kind app 칸은 actions 또는 action_needed가 있어야 해요')
      continue
    }
    if (nd.action_needed !== undefined) err(w, 'action_needed는 kind app 칸에서만 써요')

    // 답 칸
    const answer = nd.answer ?? ''
    if (!answer.trim()) {
      err(w, '답이 비었는데 fallback이 아니에요(근거 없으면 fallback "engine")')
      continue
    }
    const sents = sentencesOf(answer)
    if (sents.length > MAX_SENTENCES) err(w, `답은 ${MAX_SENTENCES}문장 이내여야 해요 (지금 ${sents.length})`)
    for (const s of sents) if (!isHaeyo(s)) err(w, `해요체로 끝나지 않는 문장: ${s}`)
    if (/119/.test(answer)) err(w, '흐름에는 「119」를 넣지 않아요(앱이 고정으로 보여 줘요)')
    const srcs = nd.sources ?? []
    if (!srcs.length) err(w, '답에는 sources가 1개 이상 있어야 해요')
    const quotes = []
    for (const s of srcs) {
      const site = siteOf(s.url ?? '')
      if (!site) err(w, `출처 도메인이 sources.json에 없어요: ${s.url}`)
      else if (s.name !== site.name) err(w, `출처 이름이 sources.json과 달라요: 「${s.name}」 ≠ 「${site.name}」`)
      if (typeof s.quote !== 'string' || !s.quote.trim()) err(w, `quote가 비었어요: ${s.url}`)
      else {
        if (len(s.quote) > MAX_QUOTE) err(w, `quote가 너무 길어요(${len(s.quote)}자)`)
        quotes.push(s.quote)
      }
    }
    checkNumbers(w, answer, quotes)
    const joined = norm(quotes.join(' '))
    for (const a of actions) if (a.id === 'call' && !joined.includes(a.phone)) err(w, `call 버튼 번호 ${a.phone}이(가) 출처 quote에 없어요`)

    // 날짜
    if (!DATE_RE.test(nd.confirmedAt ?? '')) err(w, 'confirmedAt 형식이 YYYY-MM-DD가 아니에요')
    if (!DATE_RE.test(nd.expiresAt ?? '')) err(w, 'expiresAt 형식이 YYYY-MM-DD가 아니에요')
    if (DATE_RE.test(nd.confirmedAt ?? '') && DATE_RE.test(nd.expiresAt ?? '')) {
      if (dayNum(nd.confirmedAt) > dayNum(today)) err(w, `confirmedAt이 오늘(${today})보다 뒤예요`)
      if (dayNum(nd.expiresAt) <= dayNum(today)) err(w, `만료됐어요: expiresAt ${nd.expiresAt} (오늘 ${today})`)
      const span = dayNum(nd.expiresAt) - dayNum(nd.confirmedAt)
      const limit = isTimely(answer) ? DAYS_TIMELY : DAYS_INFO
      if (span > limit) err(w, `expiresAt이 확인일로부터 ${span}일이에요(이 답은 ${limit}일 이내)`)
    }
  }

  for (const id of Object.keys(nodes)) if (!referenced.has(id)) err(f, `어느 선택지·followups에서도 안 쓰는 노드: ${id}`)

  const answerNodes = Object.values(nodes).filter((n) => !n.fallback && n.kind !== 'app').length
  const appNodes = Object.values(nodes).filter((n) => n.kind === 'app').length
  const fbNodes = Object.values(nodes).filter((n) => n.fallback === 'engine').length
  stats.push({ f, topic: data.topic, flows: flows.length, leaves, fbLeaves, answerNodes, appNodes, fbNodes })
}

for (const s of stats) {
  console.log(`${s.topic}: 질문 꼴 ${s.flows} / 끝 칸 ${s.leaves} (그중 fallback ${s.fbLeaves}) / 노드: 답 ${s.answerNodes}, 앱 ${s.appNodes}, fallback ${s.fbNodes}`)
}
if (errors.length) {
  console.error(`\n문제 ${errors.length}건`)
  for (const e of errors) console.error(' - ' + e)
  process.exit(1)
}
console.log('통과')
