import { useEffect, useRef, useState } from 'react'
import { collectTranscript, getRecognizerCtor, mergeSpeech, speechErrorText, typedWhileListening } from '../../lib/aiSearch/speechInput'
import type { RecognizerLike } from '../../lib/aiSearch/speechInput'

// 말로 입력: 지원하는 브라우저에서만 supported. 인식된 글은 setText로 입력칸에만 넣고 자동으로 보내지 않는다.
export function useSpeechInput(text: string, setText: (t: string) => void, maxChars: number, busy: boolean) {
  const Ctor = useRef(getRecognizerCtor()).current
  const rec = useRef<RecognizerLike | null>(null)
  const [listening, setListening] = useState(false)
  // 인식 결과로 입력칸에 마지막에 넣은 글(듣는 동안만 값이 있다). 손으로 고치면 이 값과 달라진다.
  const lastSpoken = useRef<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const stop = () => {
    const r = rec.current
    rec.current = null
    lastSpoken.current = null
    if (!r) return
    r.onresult = r.onerror = r.onend = null
    try { r.abort() } catch { /* 이미 끝난 인식기 */ }
    setListening(false)
  }
  useEffect(() => () => stop(), [])
  useEffect(() => { if (busy) stop() }, [busy])
  // 듣는 중에 손으로 글을 치기 시작하면 듣기를 멈춘다(인식 결과가 친 글을 덮어쓰지 않게)
  useEffect(() => {
    if (rec.current && typedWhileListening(text, lastSpoken.current)) stop()
  }, [text])
  const toggle = () => {
    if (!Ctor) return
    if (rec.current) {
      rec.current.stop()
      return
    }
    const r = new Ctor()
    const base = text
    r.lang = 'ko-KR'
    r.continuous = false
    r.interimResults = true
    r.maxAlternatives = 1
    r.onresult = (e) => {
      const { final, interim } = collectTranscript(e.results)
      const merged = mergeSpeech(base, final, interim, maxChars)
      lastSpoken.current = merged
      setText(merged)
    }
    r.onerror = (e) => setError(speechErrorText(e.error))
    r.onend = () => {
      if (rec.current === r) rec.current = null
      setListening(false)
    }
    rec.current = r
    lastSpoken.current = text
    setError(null)
    try {
      r.start()
      setListening(true)
    } catch {
      rec.current = null
    }
  }
  return { supported: !!Ctor, listening, error, clearError: () => setError(null), stop, toggle }
}
