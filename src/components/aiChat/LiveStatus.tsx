import { useEffect, useRef, useState } from 'react'
import { liveKey, liveMessage } from '../../lib/aiSearch/live'
import type { Turn } from '../../lib/aiSearch/chatTypes'

// 화면 읽기용 숨은 상태 줄: 답이 끝났을 때(또는 실패·되묻기일 때) 같은 내용을 한 번만 알린다. 흘러나오는 글자는 읽히지 않는다.
// 짧게(0.3초) 기다렸다 채우므로 연달아 바뀌어도 한 번만 채워지고, 이미 알린 내용은 다시 채우지 않는다.
const SETTLE_MS = 300

export default function LiveStatus({ last }: { last: Turn | undefined }) {
  const [text, setText] = useState('')
  const said = useRef('')
  useEffect(() => {
    const key = liveKey(last)
    if (!key) {
      setText('')
      return
    }
    if (said.current === key) return
    const t = setTimeout(() => {
      said.current = key
      setText(liveMessage(last))
    }, SETTLE_MS)
    return () => clearTimeout(t)
  }, [last])
  return (
    <p className="sr-only" role="status" aria-atomic="true">
      {text}
    </p>
  )
}
