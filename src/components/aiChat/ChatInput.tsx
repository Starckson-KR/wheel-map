import { useEffect, useId, useRef, useState } from 'react'
import type { Ref } from 'react'
import Icon from '../Icon'
import { Sentences } from '../Sentences'
import { MAX_QUESTION_CHARS, hasPersonalInfo } from '../../lib/aiSearch/validate'
import { collectTranscript, getRecognizerCtor, mergeSpeech, speechErrorText } from '../../lib/aiSearch/speechInput'
import type { RecognizerLike } from '../../lib/aiSearch/speechInput'

// 입력 줄: 알약 모양 입력 + 동그란 보내기 버튼. 글자가 없거나 답을 쓰는 중이면 보낼 수 없다.
export default function ChatInput({ placeholder, busy, onSend, inputRef }: { placeholder: string; busy: boolean; onSend: (text: string) => void; inputRef?: Ref<HTMLInputElement> }) {
  const [q, setQ] = useState('')
  const hintId = useId()
  const personal = hasPersonalInfo(q)
  const off = busy || !q.trim()
  // 말로 입력: 지원하는 브라우저에서만 버튼을 보인다. 인식된 글은 입력칸에만 넣고 자동으로 보내지 않는다.
  const Ctor = useRef(getRecognizerCtor()).current
  const rec = useRef<RecognizerLike | null>(null)
  const [listening, setListening] = useState(false)
  const [speechErr, setSpeechErr] = useState<string | null>(null)
  const stopListening = () => {
    const r = rec.current
    rec.current = null
    if (!r) return
    r.onresult = r.onerror = r.onend = null
    try { r.abort() } catch { /* 이미 끝난 인식기 */ }
    setListening(false)
  }
  useEffect(() => () => stopListening(), [])
  useEffect(() => { if (busy) stopListening() }, [busy])
  const toggleListening = () => {
    if (!Ctor) return
    if (rec.current) {
      rec.current.stop()
      return
    }
    const r = new Ctor()
    const base = q
    r.lang = 'ko-KR'
    r.continuous = false
    r.interimResults = true
    r.maxAlternatives = 1
    r.onresult = (e) => {
      const { final, interim } = collectTranscript(e.results)
      setQ(mergeSpeech(base, final, interim, MAX_QUESTION_CHARS))
    }
    r.onerror = (e) => setSpeechErr(speechErrorText(e.error))
    r.onend = () => {
      if (rec.current === r) rec.current = null
      setListening(false)
    }
    rec.current = r
    setSpeechErr(null)
    try {
      r.start()
      setListening(true)
    } catch {
      rec.current = null
    }
  }
  return (
    <>
      <form
        className="ac-inbar"
        onSubmit={(e) => {
          e.preventDefault()
          if (off) return
          stopListening()
          onSend(q)
          setQ('')
        }}
      >
        {/* 답을 쓰는 동안에도 포커스가 달아나지 않게 disabled 대신 readOnly로 잠근다 */}
        <input
          ref={inputRef}
          type="text"
          className="ac-in"
          value={q}
          maxLength={MAX_QUESTION_CHARS}
          enterKeyHint="send"
          autoComplete="off"
          aria-label="질문 입력"
          aria-describedby={personal ? hintId : undefined}
          placeholder={placeholder}
          readOnly={busy}
          onChange={(e) => {
            setQ(e.target.value)
            if (speechErr) setSpeechErr(null)
          }}
        />
        {Ctor && (
          <button
            type="button"
            className={'ac-mic' + (listening ? ' on' : '')}
            aria-label={listening ? '듣기 멈추기' : '말로 입력'}
            aria-pressed={listening}
            disabled={busy}
            onClick={toggleListening}
          >
            <Icon name={listening ? 'stopSq' : 'mic'} size={20} />
          </button>
        )}
        <button type="submit" className={'ac-send' + (off ? ' off' : '')} aria-label="보내기" disabled={off}>
          <Icon name="arrowUp" size={20} />
        </button>
      </form>
      {personal && (
        <Sentences as="p" id={hintId} className="ac-hint" role="note">
          전화번호·이메일은 가려서 보내요.
        </Sentences>
      )}
      {speechErr && (
        <p className="ac-hint" role="status">
          {speechErr}
        </p>
      )}
    </>
  )
}
