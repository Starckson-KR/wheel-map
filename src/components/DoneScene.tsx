import { useEffect, useRef, useState } from 'react'
import Celebration from './Celebration'

/** 장면이 머무는 시간(ms). 그 뒤 OUT_MS 동안 걷힌다. styles/fx.css의 .ds 시간표와 맞춘 값 */
export const DONE_SCENE_MS = 2500
const OUT_MS = 380

/**
 * 제보 접수 완료 장면(발표용 연출): 화면이 어두워지고 → 원이 튀어나오고 → 체크가 그려지고 → 글자가 아래서 올라오며 색종이가 사방으로 터진다.
 * 제보 화면(.rf) 전체를 덮고, 2.5초 뒤 저절로 걷히거나 누르면 바로 걷힌다. 장식이라 스크린리더에는 읽히지 않는다(걷힌 뒤 접수 완료 화면이 읽힌다).
 * 움직임 줄이기에서는 부르는 쪽이 아예 그리지 않는다.
 */
export default function DoneScene({ title, onEnd }: { title: string; onEnd: () => void }) {
  const [out, setOut] = useState(false)
  const end = useRef(onEnd)
  useEffect(() => {
    end.current = onEnd
  })
  useEffect(() => {
    const t = window.setTimeout(() => setOut(true), DONE_SCENE_MS)
    return () => clearTimeout(t)
  }, [])
  // 제보 화면 밖에 남는 하단 탭도 같이 어두워지게 한다(html.fx-scene, styles/fx.css). 걷히기 시작하면 같이 밝아진다
  useEffect(() => {
    if (out) return
    const root = document.documentElement
    root.classList.add('fx-scene')
    return () => root.classList.remove('fx-scene')
  }, [out])
  useEffect(() => {
    if (!out) return
    const t = window.setTimeout(() => end.current(), OUT_MS)
    return () => clearTimeout(t)
  }, [out])
  return (
    <div className={'ds' + (out ? ' out' : '')} aria-hidden="true" onClick={() => setOut(true)}>
      <span className="ds-cel">
        <i className="ds-rg" />
        <i className="ds-rg" />
        <Celebration radial count={30} seed={11} delay={450} />
        <span className="ds-disc">
          <svg width="84" height="84" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
            <path className="ds-ck" pathLength={1} d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
      </span>
      <p className="ds-t">{title}</p>
    </div>
  )
}
