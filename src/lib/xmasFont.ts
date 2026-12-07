// 연출 문구 전용 글꼴 「주아」(Jua, SIL OFL 1.1): 앱에 들어 있는 글자 부분 집합(public/fonts/jua-xmas.woff2, 라이선스는 같은 폴더 Jua-OFL.txt).
// 연출 모드가 켜질 때만 @font-face를 붙여 내려받고(평소에는 요청 0건), 실제로 불러와졌을 때만 <html class="xm-font-on">을 붙여 적용한다.
// 못 불러오면(차단 등) 본문 글꼴 그대로라 배치가 깨지지 않는다.
export const XMAS_TITLE = '작은 선물을 준비했어요'
export const XMAS_HINT = '화면을 눌러 보세요'
export const XMAS_MSG = '메리 크리스마스!'
export const XMAS_FONT_TEXTS = [XMAS_TITLE, XMAS_HINT, XMAS_MSG]
export const XMAS_FONT_FILE = 'fonts/jua-xmas.woff2'
const STYLE_ID = 'xm-font-style'
const ON_CLASS = 'xm-font-on'

/** 문구에 쓰인 글자를 겹치지 않게 모은다(공백 제외, 순서 고정). 글꼴 부분 집합을 만들 때 쓴 글자와 같다. */
export function uniqueChars(texts: readonly string[]): string {
  return [...new Set(texts.join('').replace(/\s/g, ''))].sort().join('')
}
/** 앱에 포함된 글꼴 파일 주소(순수 함수). */
export function xmasFontSrc(base: string = import.meta.env?.BASE_URL ?? '/'): string {
  return `${base}${XMAS_FONT_FILE}`
}

/** 모드가 켜지는 즉시 부른다: @font-face를 붙이고 글꼴 파일을 미리 받아 둔다. 실패는 조용히 넘어간다. */
export function loadXmasFont(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  try {
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = `@font-face{font-family:'Jua';font-style:normal;font-weight:400;font-display:swap;src:url('${xmasFontSrc()}') format('woff2')}`
    document.head.appendChild(style)
    void document.fonts
      ?.load('1em Jua', uniqueChars(XMAS_FONT_TEXTS))
      .then((faces) => {
        if (faces.length > 0 && document.getElementById(STYLE_ID)) document.documentElement.classList.add(ON_CLASS)
      })
      .catch(() => undefined)
  } catch {
    /* 못 불러와도 본문 글꼴로 보인다 */
  }
}
/** 모드가 꺼지면 되돌린다. */
export function unloadXmasFont(): void {
  if (typeof document === 'undefined') return
  document.getElementById(STYLE_ID)?.remove()
  document.documentElement.classList.remove(ON_CLASS)
}
