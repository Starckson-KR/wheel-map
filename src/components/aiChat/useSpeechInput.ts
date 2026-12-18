import { useEffect, useRef, useState } from 'react'
import { getRecognizerCtor, isSpeechBlocked, markSpeechBlocked, startSpeechSession, typedWhileListening } from '../../lib/aiSearch/speechInput'
import type { SpeechSession } from '../../lib/aiSearch/speechInput'

// 말로 입력: 지원하는 브라우저에서만 supported. 인식된 글은 setText로 입력칸에만 넣고 자동으로 보내지 않는다.
// 듣기의 시작·끝 처리는 startSpeechSession이 맡는다(이벤트가 오지 않아도 반드시 끝남).
export function useSpeechInput(text: string, setText: (t: string) => void, maxChars: number, busy: boolean) {
  const Ctor = useRef(getRecognizerCtor()).current
  const session = useRef<SpeechSession | null>(null)
  const [listening, setListening] = useState(false)
  // 인식 결과로 입력칸에 마지막에 넣은 글(듣는 동안만 값이 있다). 손으로 고치면 이 값과 달라진다.
  const lastSpoken = useRef<string | null>(null)
  const [blocked, setBlocked] = useState(() => isSpeechBlocked())
  const [error, setError] = useState<string | null>(null)
  const stop = () => {
    const s = session.current
    session.current = null
    lastSpoken.current = null
    if (s) s.cancel()
  }
  useEffect(() => () => stop(), [])
  useEffect(() => { if (busy) stop() }, [busy])
  // 듣는 중에 손으로 글을 치기 시작하면 듣기를 멈춘다(인식 결과가 친 글을 덮어쓰지 않게)
  useEffect(() => {
    if (session.current && typedWhileListening(text, lastSpoken.current)) stop()
  }, [text])
  const toggle = () => {
    if (!Ctor) return
    if (session.current) {
      session.current.stop()
      return
    }
    lastSpoken.current = text
    let me: SpeechSession | null = null
    me = session.current = startSpeechSession({
      Ctor,
      base: text,
      maxChars,
      onText: (t) => {
        lastSpoken.current = t
        setText(t)
      },
      onState: (on) => {
        setListening(on)
        if (!on) {
          if (session.current === me || session.current === null) lastSpoken.current = null
          if (session.current === me) session.current = null
        }
      },
      onError: setError,
      onBlocked: () => { markSpeechBlocked(); setBlocked(true) },
    })
    // 시작 중에 곧바로 끝난 경우(예외·오류)에도 묶이지 않게
    if (!me.isActive()) session.current = null
  }
  return { supported: !!Ctor && !blocked, listening, error, clearError: () => setError(null), stop, toggle }
}
