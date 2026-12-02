import { questionBigrams, scoreCoverage } from './knowledge'
import type { Topic } from './knowledge'
import type { AnswerAction, AnswerSource, FlowChip, FlowTurn, FlowView } from './chatTypes'

// 미리 만든 질문 흐름(data/flows/*.json)을 쓰는 순수 함수들(React·fetch 없음). 형식: data/flows/SCHEMA.md. 시험: tests/flows.test.ts
// 질문 꼴(askForms) 찾기는 AI 없이 앱의 글자 짝 점수(knowledge.ts scoreCoverage)로 한다. 기준점 미달·애매하면 부른 쪽이 앱 카드나 엔진으로 보낸다.

export type FlowSource = { name: string; url: string; quote?: string }
export type FlowAction = { id: string; phone?: string; to?: string; name?: string }
export type FlowNode = {
  label: string
  kind?: 'app'
  fallback?: 'engine'
  answer?: string
  sources?: FlowSource[]
  actions?: FlowAction[]
  action_needed?: string
  followups?: string[]
  expiresAt?: string
}
export type FlowDef = {
  id: string
  emergency?: boolean
  askForms: string[]
  needs: { question: string; options: { label: string; next: string }[] }
}
export type FlowFile = { topic: string; title?: string; flows: FlowDef[]; nodes: Record<string, FlowNode> }

type Form = { file: FlowFile; flow: FlowDef; text: string; bg: Set<string>; places: Set<string> }
export type FlowSet = { files: FlowFile[]; forms: Form[] }

// 두 글자 조각으로는 못 맞는 말투를 맞춘다: 「불러요·부르는」, 한 글자 낱말로 흩어지는 「비 올 때·비 오는 날」. 질문과 질문 꼴 양쪽에 같게 쓴다.
const norm = (s: string): string =>
  s
    .normalize('NFC')
    .replace(/불러(요|줘|줄|야|서|도)?|부르(는|려|고|면|세요)?/g, '부르')
    .replace(/비(가|도)?\s*(많이|엄청|너무|세게|심하게)\s*(와요?|오네요?|옵니다|오는데요?|올\s*때|오고|내려요?|쏟아\S*)/g, '비많이올때')
    .replace(/비\s*(올\s*때|오는\s*날|오는|올|오면)/g, '비오는날')

// 장소 종류 낱말: 질문에 있는데 질문 꼴에 없으면 다른 질문이다(「엘리베이터 있는 식당」은 「엘리베이터 있는 병원」이 아니고, 「엘리베이터 있는 지하철역」은 고장 신고가 아니다)
const PLACE_RE = /식당|음식점|밥집|맛집|카페|병원|의원|약국|마트|편의점|경로당|학교|교회|성당|주차장|대피소|주민센터|은행|치과|한의원|내과|소아과|복지관|도서관|시장|지하철역|전철역|지하철|전철/g
// 지하철·전철·지하철역·전철역은 같은 장소로 본다(「지하철역 엘리베이터 고장」이 「지하철 엘리베이터가 안 돼요」 꼴에 맞게)
const placesOf = (s: string): Set<string> => new Set((s.match(PLACE_RE) ?? []).map((p) => (/지하철|전철/.test(p) ? '지하철' : p)))

// 「어디 있어요·위치」를 묻는 질문은 고장·신고 꼴과 다르다(「엘리베이터 위치」「지하철 엘리베이터 어디 있어요」가 고장 신고로 가면 안 된다)
const LOCATE_RE = /위치|어디|있는|있나|있어/
const PROBLEM_RE = /고장|신고|멈|파손|망가|깨졌|깨진|안\s*돼|안돼|민원/

const NO_PLACE_FACTOR = 0.99
const ASKS_WHERE = /위치|어디|있는\s*역/
const TIE = 0.015 // 이 안쪽 차이는 같은 점수로 본다

export function makeFlowSet(files: FlowFile[]): FlowSet {
  const forms: Form[] = []
  for (const file of files)
    for (const flow of file.flows)
      for (const raw of flow.askForms) {
        const text = norm(raw)
        forms.push({ file, flow, text, bg: new Set(questionBigrams(text)), places: placesOf(text) })
      }
  return { files, forms }
}

// ---------- 찾기 ----------
// 점수 = 질문이 질문 꼴에 덮인 비율(드문 낱말일수록 무겁게)과 질문 꼴이 질문에 덮인 비율의 조화평균. 한쪽만 맞으면 낮아서 「병원」 한 낱말만으로는 들어가지 않는다.
export const FLOW_MIN = 0.62
// 분류가 고른 주제와 흐름 묶음의 짝. 짝이 맞으면 기준을 조금 낮추고, 분류가 다른 주제를 골랐으면(화장실·가맹점 등) 올린다.
const TOPIC_PAIRS: Record<string, readonly Topic[]> = {
  hospital: ['facility'],
  mobility: ['benefit'],
  report: ['howto', 'agency'],
  'benefits-apply': ['benefit'],
  bus: ['bus'],
  weather: [],
}
const BONUS = 0.05
const PENALTY = 0.08

export type FlowHit = { file: FlowFile; flow: FlowDef; score: number }

export function matchScore(raw: string, set: FlowSet): { form: Form; score: number }[] {
  if (!set.forms.length) return []
  const question = norm(raw)
  const docs = set.forms
  const { score, max } = scoreCoverage(docs, (f) => f.text, question)
  const q = new Set(questionBigrams(question))
  const qPlaces = placesOf(question)
  if (!max || !q.size) return []
  return docs.map((form, i) => {
    let hit = 0
    for (const b of form.bg) if (q.has(b)) hit++
    if (hit < Math.min(2, form.bg.size)) return { form, score: 0 } // 두 글자 조각 하나만 같은 질문(「병원」「신고」 한 낱말)은 뜻을 알 수 없다(질문 꼴 자체가 한 조각뿐이면 그 하나)
    if (LOCATE_RE.test(raw) && !PROBLEM_RE.test(raw) && PROBLEM_RE.test(form.text)) return { form, score: 0 }
    for (const p of qPlaces) if (!form.places.has(p)) return { form, score: 0 }
    const fwd = score[i] / max
    const rev = form.bg.size ? hit / form.bg.size : 0
    const base = fwd + rev > 0 ? (2 * fwd * rev) / (fwd + rev) : 0
    // 질문 꼴에는 장소가 있는데 질문엔 없으면 조금 깎는다(장소 없는 질문도 맞되, 장소가 같은 꼴보다 앞서지 않게)
    if (form.places.size && !qPlaces.size) return { form, score: ASKS_WHERE.test(raw) ? 0 : base * NO_PLACE_FACTOR } // 위치를 묻는데 장소가 없으면 장소가 있는 꼴과는 맞추지 않는다
    return { form, score: base }
  })
}

export function findFlow(set: FlowSet, question: string, topic?: string): FlowHit | null {
  let best: FlowHit | null = null
  for (const { form, score } of matchScore(question, set)) {
    const pair = TOPIC_PAIRS[form.file.topic] ?? []
    const need = FLOW_MIN - (topic && (pair as readonly string[]).includes(topic) ? BONUS : 0) + (topic && !(pair as readonly string[]).includes(topic) ? PENALTY : 0)
    if (score < need) continue
    if (!best || score > best.score + TIE) best = { file: form.file, flow: form.flow, score } // 거의 같은 점수면 먼저 본 꼴(묶음 순서)을 지킨다
  }
  return best
}

// ---------- 움직이기 ----------
const ymd = (now: number): string => {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// 만료일 당일까지는 쓴다(만료일이 지나야 건너뛴다)
export const isExpired = (node: FlowNode, now: number): boolean => !!node.expiresAt && ymd(now) > node.expiresAt

// 지도에서 그 상황 칩을 켜서 여는 주소. flood_layer·shade_layer는 칩에 묶인 레이어라 가장 가까운 칩(비 오는 날·더운 날)으로 잇는다.
const MAP_NEEDED: Record<string, { layer: string; icon: string }> = {
  rain_map: { layer: 'chip-rain', icon: 'rain' },
  flood_layer: { layer: 'chip-rain', icon: 'drop' },
  hot_map: { layer: 'chip-hot', icon: 'sun' },
  shade_layer: { layer: 'chip-hot', icon: 'umbrella' },
}

function actionsOf(node: FlowNode): AnswerAction[] {
  const out: AnswerAction[] = []
  for (const a of node.actions ?? []) {
    if (a.id === 'call' && a.phone) out.push({ id: 'call', phone: a.phone, ...(a.name ? { name: a.name } : {}) })
    else if (a.id === 'route') out.push({ id: 'route', ...(a.to ? { to: a.to } : {}) })
    else if (a.id === 'bus' || a.id === 'facilities' || a.id === 'report_new' || a.id === 'my_reports' || a.id === 'agency' || a.id === 'benefits') out.push({ id: a.id })
  }
  const map = node.action_needed ? MAP_NEEDED[node.action_needed] : undefined
  if (map) out.push({ id: 'map', layer: map.layer, icon: map.icon, label: node.label })
  return out
}

// 같은 주소의 근거 구절이 여러 개여도 출처 카드는 한 장
const sourcesOf = (node: FlowNode): AnswerSource[] =>
  (node.sources ?? []).filter((s, i, all) => all.findIndex((x) => x.url === s.url) === i).map((s) => {
    let domain = ''
    try {
      domain = new URL(s.url).hostname.replace(/^www\./, '')
    } catch {
      /* 주소가 깨졌으면 비운다 */
    }
    return { name: s.name, domain, url: s.url, title: s.name }
  })

const chipsOf = (file: FlowFile, ids: string[] | undefined): FlowChip[] =>
  (ids ?? []).flatMap((id) => (file.nodes[id] ? [{ label: file.nodes[id].label, next: id }] : [])).slice(0, 3)

// 흐름의 첫 칸: 꼬리 질문과 선택지
export function startTurn(hit: { file: FlowFile; flow: FlowDef }, root: string): FlowTurn {
  const { file, flow } = hit
  return {
    topic: file.topic,
    flowId: flow.id,
    root,
    emergency: flow.emergency || undefined,
    view: { kind: 'ask', question: flow.needs.question, options: flow.needs.options.map((o) => ({ label: o.label, next: o.next })) },
  }
}

export type Step = { kind: 'turn'; flow: FlowTurn } | { kind: 'engine' }

// 선택지·칩으로 다음 칸에 닿았을 때. 엔진 칸·만료 칸·없는 칸·내용이 빈 칸은 엔진으로 보낸다.
export function stepTo(set: FlowSet, from: { topic: string; flowId: string; root: string }, next: string, now: number): Step {
  const file = set.files.find((f) => f.topic === from.topic)
  const node = file?.nodes[next]
  if (!file || !node || node.fallback === 'engine' || isExpired(node, now)) return { kind: 'engine' }
  const actions = actionsOf(node)
  const view: FlowView = node.kind === 'app' ? { kind: 'node', answer: '', sources: [], actions, chips: chipsOf(file, node.followups) } : { kind: 'node', answer: node.answer ?? '', sources: sourcesOf(node), actions, chips: chipsOf(file, node.followups) }
  if (view.kind === 'node' && !view.answer && !view.actions.length) return { kind: 'engine' }
  return { kind: 'turn', flow: { topic: from.topic, flowId: from.flowId, root: from.root, view } }
}

// 엔진으로 보낼 말: 처음 물은 말 + 고른 칸 이름(120자까지)
export const engineQuestion = (root: string, label: string): string => (root.includes(label) ? root : `${root} ${label}`).slice(0, 120)
