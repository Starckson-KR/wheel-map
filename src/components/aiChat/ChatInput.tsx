import { useId, useState } from 'react'
import type { Ref } from 'react'
import Icon from '../Icon'
import { Sentences } from '../Sentences'
import { MAX_QUESTION_CHARS, hasPersonalInfo } from '../../lib/aiSearch/validate'

// 입력 줄: 알약 모양 입력 + 동그란 보내기 버튼. 글자가 없거나 답을 쓰는 중이면 보낼 수 없다.
export default function ChatInput({ placeholder, busy, onSend, inputRef, initial = '' }: { placeholder: string; busy: boolean; onSend: (text: string) => void; inputRef?: Ref<HTMLInputElement>; initial?: string }) {
  const [q, setQ] = useState(initial)
  const hintId = useId()
  const personal = hasPersonalInfo(q)
  const off = busy || !q.trim()
  return (
    <>
      <form
        className="ac-inbar"
        onSubmit={(e) => {
          e.preventDefault()
          if (off) return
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
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="submit" className={'ac-send' + (off ? ' off' : '')} aria-label="보내기" disabled={off}>
          <Icon name="arrowUp" size={20} />
        </button>
      </form>
      {personal && (
        <Sentences as="p" id={hintId} className="ac-hint" role="note">
          전화번호·이메일은 가려서 보내요.
        </Sentences>
      )}
    </>
  )
}
