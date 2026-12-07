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
  start(): void
  stop(): void
  abort(): void
}
export type RecognizerCtor = new () => RecognizerLike

/** 이 브라우저의 음성 인식 생성자. 없으면 null(버튼을 숨긴다). */
export function getRecognizerCtor(win: unknown = typeof window === 'undefined' ? undefined : window): RecognizerCtor | null {
  const w = win as { SpeechRecognition?: RecognizerCtor; webkitSpeechRecognition?: RecognizerCtor } | undefined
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

/** 인식기 오류 코드 → 화면에 보일 한 줄. 사용자가 직접 멈춘 경우(aborted)는 보이지 않는다. */
export function speechErrorText(code: string): string | null {
  switch (code) {
    case 'aborted':
      return null
    case 'not-allowed':
    case 'service-not-allowed':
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
