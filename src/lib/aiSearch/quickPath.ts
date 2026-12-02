// 「급할 때 바로」: 분류(AI)보다 먼저, 낱말만 보고 그 턴 맨 위에 바로 하기 카드를 띄운다. 순수 함수(시험: tests/quickPath.test.ts).
// 전화번호는 119·112만 쓴다. 원래 흐름(앱 카드·엔진 답)은 그대로 이어진다.
// 방향: 응급을 놓치는 것(거짓 음성)이 더 위험하니 넓게 잡고, 주소·번호·물건·정보 질문 같은 눈에 띄는 거짓 양성만 막는다.
export type QuickKind = 'emergency' | 'threat' | 'toilet' | 'rain' | 'hot'
export type QuickTarget = { kind: QuickKind; label: string; icon: string; tone: 'alert' | 'normal'; href?: string; hash?: string }

// 비교용 글: 공백을 하나로 접는다(「수리비가 너무」의 「비가 너무」를 걸러 내려면 낱말 시작을 봐야 해서 공백은 남긴다)
const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()
const sq = (s: string) => s.replace(/\s+/g, '')

// 규칙은 정규식이거나 글을 받아 참·거짓을 주는 함수(공백을 접은 글과 공백을 뺀 글 양쪽에 쓰인다)
type Rule = RegExp | ((t: string) => boolean)
const test = (r: Rule, t: string) => (typeof r === 'function' ? r(t) : r.test(t))
const hit = (rules: Rule[], text: string) => rules.some((r) => test(r, text))

// 119·112 숫자: 주소·번호·호수(「서양로 112」「119번길」「119호」「062-112-1234」「119번 버스」)가 아닐 때만
const numberCall = (n: string): RegExp =>
  new RegExp(String.raw`(?<![\d로길-]\s*)${n}(?!\d|-\d|\s*(번길|번지|번\s*(버스|노선|지선|간선)|호(?!출)|호선|동(?!시|의|안)|층|월|일(?!단|러|찍)))`)

// 쓰러짐: 물건이 주어로 쓰러진 얘기(「쓰러진 가로수」「가로수가 쓰러졌어요」)이거나 사람은 괜찮다는 말이면 제외. 그 밖(「나무에 부딪혀 쓰러졌어요」「자전거 타다 쓰러졌어요」)은 응급.
// 휠체어는 사람이 타고 있을 수 있어 물건에 넣지 않는다.
const FALL = /쓰러(졌|지|져|진|질|짐)/
const THING = /가로수|나무|간판|신호등|볼라드|가로등|화분|자전거|킥보드|표지판|전봇대|전신주|입간판|펜스|기둥|쓰레기통|오토바이|바리케이드|라바콘|안내판/
const SAFE = /사람(은|이|도)?\s*(괜찮|무사|안\s*다)|다친\s*(사람|분)\s*(은\s*)?(없|아무)|아무(도|가)\s*(안\s*)?다치|다친\s*데\s*없/
const THING_SRC = THING.source
const THING_FALLEN = new RegExp(String.raw`쓰러(진|져\s*있는)\s*(${THING_SRC})|(${THING_SRC})(\s*(한|두|세|네|\d+)\s*(그루|개|대|채|곳|군데))?\s*(이|가|도|들이|은|는)\s*\S{0,4}\s*쓰러(졌|져|지)`)
const fallen = (t: string) => FALL.test(t) && !SAFE.test(t) && !THING_FALLEN.test(t)
const hurt = (t: string) => /다쳤|다쳐|다친/.test(t) && !SAFE.test(t)

// 교통사고: 그 낱말뿐이거나 지금 일어난 말(났·당했·다쳤·방금·치였·부딪)이 같이 있을 때만. 정보를 묻는 낱말만 있으면 제외.
const CRASH = /교통\s*사고/
const crash = (t: string) => {
  if (!CRASH.test(t)) return false
  if (/방금|지금|났|당했|다쳤|치였|치여|부딪/.test(t)) return true // 지금 일어난 말이 있으면 정보 낱말이 같이 있어도 119
  if (/후유증|보험|보상|합의|등록|처리|통계|예방|혜택|다발|환자|입원/.test(t)) return false
  const rest = t.replace(/교통\s*사고/g, '').replace(/[\s!?.~,]/g, '')
  return rest === '' || /^(이에요|예요|이야|야|요|입니다|임)$/.test(rest)
}

// 찔림: 가볍고 흔한 것(가시·바늘·주사 등)은 제외. 칼·흉기·누가 없는 「찔렸어요」도 119, 칼·흉기·누가가 있으면 112도.
const STAB = /찔(렸|려|린|렀|러)/
const STAB_MILD = /가시|바늘|압정|핀에|못에|유리|연필|포크|젓가락|장미|침에|주사|선인장|나뭇가지|생선뼈|양심/
const stabbed = (t: string) => STAB.test(t) && !STAB_MILD.test(t)
const stabbedByPerson = (t: string) => stabbed(t) && /(칼|흉기|누가|누군가).{0,6}찔(렸|려|린|렀|러)/.test(t)

// 강도: 경사·기울기·세기 쪽 낱말이 같이 있으면 제외, 그 밖에는 모두 위협(집에 강도가 들었어요·강도 신고)
const robber = (t: string) => /강도/.test(t) && !/경사|기울기|세기|빗물|바람|운동|조명|하중|압력|밝기|난이도|소음|지진|햇빛|일사|자외선/.test(t)

// 어지러움: 토하거나 숨이 막히거나 못 설 만큼일 때만(「토요일」「숨은 괜찮아요」는 아님)
const dizzy = /(어지럽|어지러|현기증).{0,12}(쓰러|토(할|하|했|해|한|나|를|가\s*나)|구토|숨(이|을|쉬|쉴|막)|가슴|못\s*(서|걷|일어|움직))|(쓰러질|토할|숨이?\s*차|가슴이?\s*답답)\S{0,6}\s*(어지럽|어지러|현기증)/

const EMERGENCY: Rule[] = [
  fallen,
  hurt,
  /피(가|를|도)?(\s*)(나|많이|철철|흘|쏟|토)/,
  /숨(을|이)?\s*(못|안|막|가빠|차)/,
  /숨\s*쉬기(가|도)?\s*(너무\s*)?(힘|어려|곤란)/,
  /숨(을|이)?\s*쉴\s*수(가)?\s*(없|엄)/,
  /넘어(져|졌|지)\S{0,6}\s*못\s*일어/,
  /(차|버스|오토바이|택시|트럭|자동차)에\s*(치였|치여|치인|치임)/,
  crash,
  // 화재(불이 났어요·불이야). 「화재 예방」「불이 안 켜져요」는 아님
  /불(이)?\s*났|불났|불이야|화재(가)?\s*(났|발생)/,
  // 가슴 통증
  /가슴(이|가)?\s*(아파|아프|통증|쥐어|조여)|흉통/,
  /낙상(?!\s*(예방|방지|위험))/,
  stabbed,
  dizzy,
  /호흡(이|을)?\s*(곤란|이상|힘들|어렵)|숨막|의식(을|이)?\s*(잃|없|불명|희미)|의식불명/,
  /응급|심정지|심장(이|을)?\s*(멈|마비|아파)|경련|발작|기절|구급차|위급/,
  numberCall('119'),
  /(가슴|배|머리)(가|이)?\s*(너무\s*)?(아파서\s*못|찢어)/,
]
const THREAT: Rule[] = [
  /따라(와|오|온|다니|붙)|쫓아(와|오|온|다니)/,
  /위협(?!\s*(이|은|이란)?\s*(되|적|요소|요인|될))|협박|폭행|폭력|때리|때려|맞았|맞고\s*있|스토킹|스토커|성추행|추행|성폭|납치|도둑/,
  /위협적인?\s*(사람|인물|남자|여자|행동)/,
  robber,
  stabbedByPerson,
  /칼\s*(을\s*)?(든|들고|들었|가지고|휘두|꺼내|꺼냈)|흉기|칼부림|칼로\s*(위협|찌)/,
  /경찰(을|좀)?\s*(불러|부르|에\s*신고|한테\s*신고|에게\s*신고)/,
  /(범죄|폭력)(를|에)?\s*(당|피해)/,
  numberCall('112'),
]
const TOILET: Rule[] = [/화장실.{0,8}급(해|한|하|히|합)/, /급(해|한|하|히)\S{0,6}화장실/, /(소변|오줌|대변|똥)(이|을|가)?\s*(마려|급|참)/, /화장실\S{0,4}(참을\s*수\s*없|못\s*참)/]
const RAIN: Rule[] = [
  /(^|\s)비(가|도|는)?\s*(너무|많이|엄청|쏟아|퍼부|세게|심하|무섭)/,
  /폭우|호우|장대비|장마|침수|홍수|태풍|물(이|에)\s*(차|잠|넘|찼)/,
]
const HOT: Rule[] = [
  /(너무|많이|엄청|진짜|되게)\s*더(워|운|웠)/,
  /폭염|무더위|열사병|찜통|열대야|더위\s*(먹|때문)|더워서\s*(쓰러|어지|힘들|죽)/,
]

export function quickKinds(question: string): QuickKind[] {
  const t = norm(question)
  const out: QuickKind[] = []
  if (hit(EMERGENCY, t) || hit(EMERGENCY, sq(t))) out.push('emergency')
  if (hit(THREAT, t) || hit(THREAT, sq(t))) out.push('threat')
  if (hit(TOILET, t) || hit(TOILET, sq(t))) out.push('toilet')
  if (hit(RAIN, t)) out.push('rain')
  if (hit(HOT, t)) out.push('hot')
  return out
}

// 버튼은 짧은 글만. 화장실·비·폭염은 동행지도를 그 상황 칩이 켜진 채로 연다(BarrierMap의 layer=chip-…)
const TARGETS: Record<QuickKind, QuickTarget> = {
  emergency: { kind: 'emergency', label: '119 전화하기', icon: 'phone', tone: 'alert', href: 'tel:119' },
  threat: { kind: 'threat', label: '112 전화하기', icon: 'phone', tone: 'alert', href: 'tel:112' },
  toilet: { kind: 'toilet', label: '가까운 장애인화장실', icon: 'toilet', tone: 'normal', hash: '#/map?layer=chip-toilet' },
  rain: { kind: 'rain', label: '비 오는 날 지도', icon: 'rain', tone: 'normal', hash: '#/map?layer=chip-rain' },
  hot: { kind: 'hot', label: '더운 날 지도', icon: 'sun', tone: 'normal', hash: '#/map?layer=chip-hot' },
}

export const quickTargets = (question: string): QuickTarget[] => quickKinds(question).map((k) => TARGETS[k])
// extra: 낱말과 상관없이 더할 종류(응급이 섞일 수 있는 질문 흐름의 119). 이미 있으면 겹치지 않는다.
export const quickTargetsWith = (question: string, extra: QuickKind[]): QuickTarget[] => [...new Set([...extra, ...quickKinds(question)])].map((k) => TARGETS[k])
