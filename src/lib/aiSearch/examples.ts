// 예시 질문(홈 대화·지도 대화 시트·지도 검색 목록이 함께 쓴다). 사본을 만들지 않는다.
export const EXAMPLES = ['휠체어로 병원 갈 때 차를 부를 수 있나요?', '장애인 주차표지는 어디서 신청해요?', '경사로가 막혔는데 어디에 알려요?']

/** 홈 대화 첫 화면의 예시 줄: 공통 세 문장 + 한 줄. 동행지도 쪽은 EXAMPLES 세 문장을 그대로 쓴다. */
export const HOME_EXAMPLES: string[] = [...EXAMPLES, '부모님이 받을 수 있는 지원이 있을까요?']

/** 지도 검색 목록(빈 입력)에 칩으로 두는 두 문장 */
export const SEARCH_CHIPS: string[] = [EXAMPLES[0], EXAMPLES[2]]

/** 검색 목록의 예시 질문 칩: 「물어보기」 줄과 같은 규칙(엔진이 켜져 있고 물어볼 길이 있을 때)에 입력이 빈 화면에서만 */
export const showAskChips = (engineOn: boolean, canAsk: boolean, view: string): boolean => engineOn && canAsk && view === 'recommend'

/** 첫 화면 검색창 안쪽 끝의 「AI」 표시: 엔진이 켜져 있고 검색 목록이 닫혀 있을 때 */
export const showAiPill = (engineOn: boolean, searchOpen: boolean): boolean => engineOn && !searchOpen
