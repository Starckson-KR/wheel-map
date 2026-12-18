// 말로 입력: 브라우저 내장 음성 인식(Web Speech API) 도우미. 서버로 보내는 것은 없다.

export interface SpeechAlt { transcript: string }
export interface SpeechResultLike { isFinal: boolean; 0: SpeechAlt; length: number }
export interface SpeechEventLike { resultIndex: number; results: ArrayLike<SpeechResultLike> }
export interface SpeechErrorLike { error: string }
export interface RecognizerLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((e: SpeechEventLike) => void) | null
  onerror: ((e: SpeechErrorLike) => void) | null
  onend: (() => void) | null
  onstart?: (() => void) | null
  onaudiostart?: (() => void) | null
  onspeechstart?: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
export type RecognizerCtor = new () => RecognizerLike

/** 이 브라우저의 음성 인식 생성자. 없으면 null(버튼을 숨긴다). */
export function getRecognizerCtor(win: unknown = typeof window === 'undefined' ? undefined : window): RecognizerCtor | null {
  const w = win as { SpeechRecognition?: RecognizerCtor; webkitSpeechRecognition?: RecognizerCtor; navigator?: { userAgent?: string } } | undefined
  // Electron 같은 곳은 생성자만 있고 실제로는 동작하지 않는다
  if (/Electron\//.test(w?.navigator?.userAgent ?? '')) return null
  return w?.SpeechRecognition ?? w?.webkitSpeechRecognition ?? null
}

/** 한 번의 인식 결과 목록에서 확정된 글과 아직 바뀔 수 있는 글을 나눠 모은다. */
export function collectTranscript(results: ArrayLike<SpeechResultLike>): { final: string; interim: string } {
  let final = ''
  let interim = ''
  for (let i = 0; i < results.length; i++) {
    const r = results[i]
    const t = r[0]?.transcript ?? ''
    if (r.isFinal) final += t
    else interim += t
  }
  return { final, interim }
}

/** 말하기 전에 이미 입력칸에 있던 글(base) 뒤에 인식된 글을 붙인다. 공백은 한 칸으로, 길이는 max까지. */
export function mergeSpeech(base: string, final: string, interim: string, max: number): string {
  const spoken = (final + interim).replace(/\s+/g, ' ').trim()
  if (!spoken) return base
  const head = base.replace(/\s+$/, '')
  return (head ? head + ' ' + spoken : spoken).slice(0, max)
}

/** 듣는 중에 입력칸의 글이 마지막으로 인식 결과를 넣은 글과 다르면 사용자가 손으로 고친 것이다(이때 듣기를 멈춰 친 글을 지키는 데 쓴다). */
export function typedWhileListening(current: string, lastSpoken: string | null): boolean {
  return lastSpoken !== null && current !== lastSpoken
}

/** 이 기기에서 음성 인식 서비스 자체를 쓸 수 없을 때(아이폰에서 Siri가 꺼짐, 홈 화면 앱 등) 보일 글. */
export const SPEECH_BLOCKED_TEXT = '이 기기에서는 말로 입력을 쓸 수 없어요. 글로 입력해 주세요.'
const SPEECH_BLOCKED_KEY = 'wheelmap.speechBlocked'
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
function defaultStorage(): StorageLike | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage } catch { return null }
}
/** 이번 방문에서 음성 인식이 막힌 기기로 확인됐는지(마이크 버튼을 숨기는 데 쓴다). */
export function isSpeechBlocked(storage: StorageLike | null = defaultStorage()): boolean {
  try { return storage?.getItem(SPEECH_BLOCKED_KEY) === '1' } catch { return false }
}
export function markSpeechBlocked(storage: StorageLike | null = defaultStorage()): void {
  try { storage?.setItem(SPEECH_BLOCKED_KEY, '1') } catch { /* 저장 못 해도 이번 화면에서만 숨김 */ }
}

/** 인식기 오류 코드 → 화면에 보일 한 줄. 사용자가 직접 멈춘 경우(aborted)는 보이지 않는다. */
export function speechErrorText(code: string): string | null {
  switch (code) {
    case 'aborted':
      return null
    case 'service-not-allowed':
      return SPEECH_BLOCKED_TEXT
    case 'not-allowed':
      return '마이크를 쓸 수 없어요. 브라우저에서 마이크를 허용해 주세요.'
    case 'no-speech':
      return '말씀이 들리지 않았어요. 다시 말해 주세요.'
    case 'audio-capture':
      return '마이크를 찾지 못했어요.'
    case 'network':
      return '음성 인식 연결이 원활하지 않아요.'
    default:
      return '말씀을 알아듣지 못했어요. 다시 말해 주세요.'
  }
}

export interface SpeechSessionOptions {
  Ctor: RecognizerCtor
  base: string
  maxChars: number
  onText: (text: string) => void
  onState: (listening: boolean) => void
  onError: (message: string | null) => void
  /** 인식 서비스가 이 기기에서 막힌 경우(service-not-allowed)에 한 번 불린다. */
  onBlocked?: () => void
  /** 시작 신호(onstart·결과·오류)가 하나도 없을 때 포기하는 시간. 권한 팝업을 보는 시간을 고려해 넉넉히 */
  startTimeoutMs?: number
  /** 멈춤을 눌렀는데 onend가 안 올 때 강제로 끝내는 시간 */
  stopGraceMs?: number
  /** 한 번 듣는 최대 시간 */
  maxMs?: number
}
export interface SpeechSession {
  /** 사용자가 멈춤을 누름: 마지막 결과를 받고 끝낸다. 이미 멈추는 중이면 바로 강제로 끝낸다. */
  stop(): void
  /** 조용히 끝낸다(화면 이동·손으로 입력·보내기). */
  cancel(): void
  isActive(): boolean
}

const NO_SPEECH = '말씀이 들리지 않았어요. 다시 말해 주세요.'

/**
 * 인식기 한 번의 듣기. 어떤 순서로 이벤트가 오든(또는 오지 않든) 반드시 onState(false)로 끝난다.
 * 반드시 버튼 누름 처리 안에서 동기로 불러야 한다(await 뒤에서 start()를 부르면 모바일이 막는다).
 */
export function startSpeechSession(o: SpeechSessionOptions): SpeechSession {
  let done = false
  let alive = false
  let gotResult = false
  let stopping = false
  let r: RecognizerLike | null = null
  let tStart: ReturnType<typeof setTimeout> | undefined
  let tStop: ReturnType<typeof setTimeout> | undefined
  let tMax: ReturnType<typeof setTimeout> | undefined
  let vis: (() => void) | undefined

  const finish = (msg: string | null) => {
    if (done) return
    done = true
    clearTimeout(tStart)
    clearTimeout(tStop)
    clearTimeout(tMax)
    if (vis && typeof document !== 'undefined') document.removeEventListener('visibilitychange', vis)
    const x = r
    r = null
    if (x) {
      x.onresult = x.onerror = x.onend = null
      x.onstart = x.onaudiostart = x.onspeechstart = null
      try { x.abort() } catch { /* 이미 끝난 인식기 */ }
    }
    o.onState(false)
    if (msg) o.onError(msg)
  }
  const markAlive = () => {
    alive = true
    clearTimeout(tStart)
  }

  try {
    r = new o.Ctor()
    r.lang = 'ko-KR'
    r.continuous = false
    r.interimResults = true
    r.maxAlternatives = 1
  } catch {
    o.onError('말로 입력을 쓸 수 없어요. 글자로 입력해 주세요.')
    o.onState(false)
    done = true
    return { stop() {}, cancel() {}, isActive: () => false }
  }
  const rec = r
  rec.onstart = rec.onaudiostart = rec.onspeechstart = markAlive
  rec.onresult = (e) => {
    markAlive()
    const { final, interim } = collectTranscript(e.results)
    const merged = mergeSpeech(o.base, final, interim, o.maxChars)
    if (merged !== o.base) gotResult = true
    o.onText(merged)
  }
  rec.onerror = (e) => {
    markAlive()
    if (e.error === 'service-not-allowed') o.onBlocked?.()
    // 오류 뒤에 onend가 오지 않아도 묶이지 않게 바로 끝낸다
    finish(speechErrorText(e.error))
  }
  rec.onend = () => finish(gotResult ? null : NO_SPEECH)

  o.onError(null)
  try {
    rec.start()
  } catch {
    finish('말로 입력을 시작하지 못했어요. 잠시 뒤 다시 눌러 주세요.')
    return { stop() {}, cancel() {}, isActive: () => false }
  }
  // start() 안에서 곧바로 오류·끝이 온 경우: 이미 끝났으니 「듣는 중」으로 되돌리지 않는다
  if (done) return { stop() {}, cancel() {}, isActive: () => false }
  o.onState(true)
  tStart = setTimeout(() => { if (!alive) finish('음성 인식이 응답하지 않아요. 글자로 입력해 주세요.') }, o.startTimeoutMs ?? 12000)
  tMax = setTimeout(() => session.stop(), o.maxMs ?? 30000)
  // 화면을 끄거나 탭을 바꾸면 모바일이 듣기를 끊는다: 상태가 남지 않게 정리
  if (typeof document !== 'undefined') {
    vis = () => { if (document.visibilityState === 'hidden') finish(null) }
    document.addEventListener('visibilitychange', vis)
  }
  const session: SpeechSession = {
    stop() {
      if (done) return
      if (stopping) return finish(gotResult ? null : NO_SPEECH)
      stopping = true
      clearTimeout(tStart)
      try { rec.stop() } catch { return finish(null) }
      tStop = setTimeout(() => finish(gotResult ? null : NO_SPEECH), o.stopGraceMs ?? 1500)
    },
    cancel() { finish(null) },
    isActive: () => !done,
  }
  return session
}
