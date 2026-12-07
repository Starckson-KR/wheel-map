import { useEffect, useRef, useState } from 'react'
import { collectTranscript, getRecognizerCtor, mergeSpeech, speechErrorText } from '../../lib/aiSearch/speechInput'
import type { RecognizerLike } from '../../lib/aiSearch/speechInput'

// 말로 입력: 지원하는 브라우저에서만 supported. 인식된 글은 setText로 입력칸에만 넣고 자동으로 보내지 않는다.
export function useSpeechInput(text: string, setText: (t: string) => void, maxChars: number, busy: boolean) {
  const Ctor = useRef(getRecognizerCtor()).current
  const rec = useRef<RecognizerLike | null>(null)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stop = () => {
    const r = rec.current
    rec.current = null
    if (!r) return
    r.onresult = r.onerror = r.onend = null
    try { r.abort() } catch { /* 이미 끝난 인식기 */ }
    setListening(false)
  }
  useEffect(() => () => stop(), [])
  useEffect(() => { if (busy) stop() }, [busy])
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
      setText(mergeSpeech(base, final, interim, maxChars))
    }
    r.onerror = (e) => setError(speechErrorText(e.error))
    r.onend = () => {
      if (rec.current === r) rec.current = null
      setListening(false)
    }
    rec.current = r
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
