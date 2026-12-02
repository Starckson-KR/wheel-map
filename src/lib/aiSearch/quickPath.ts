// 「급할 때 바로」: 분류(AI)보다 먼저, 낱말만 보고 그 턴 맨 위에 바로 하기 카드를 띄운다. 순수 함수(시험: tests/quickPath.test.ts).
// 전화번호는 119·112만 쓴다. 원래 흐름(앱 카드·엔진 답)은 그대로 이어진다.
export type QuickKind = 'emergency' | 'threat' | 'toilet' | 'rain' | 'hot'
export type QuickTarget = { kind: QuickKind; label: string; icon: string; tone: 'alert' | 'normal'; href?: string; hash?: string }

// 비교용 글: 공백을 하나로 접는다(「수리비가 너무」의 「비가 너무」를 걸러 내려면 낱말 시작을 봐야 해서 공백은 남긴다)
const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()
const sq = (s: string) => s.replace(/\s+/g, '')

const EMERGENCY = [
  // 사람이 쓰러진 경우만. 가로수·간판 같은 물건이 쓰러진 것(「쓰러진 가로수」)은 길 위 장애물이라 제외
  /(?<!(가로수|나무|전봇대|전신주|간판|표지판|입간판|펜스|기둥|자전거|오토바이|킥보드|쓰레기통)(가|이|도|는)?\s*)쓰러(졌|지|져|진|질|짐)(?!\s*(있는\s*|있던\s*)?(가로수|나무|전봇대|전신주|간판|표지판|입간판|펜스|기둥|자전거|오토바이|킥보드|쓰레기통))/,
  /다쳤|다쳐|다친/,
  /피(가|를|도)?(\s*)(나|많이|철철|흘|쏟)/,
  /숨(을|이)?\s*(못|안|막|가빠|차)/,
  /숨\s*쉬기(가|도)?\s*(너무\s*)?(힘|어려|곤란)/,
  // 교통사고는 낱말만으로도 119. 같은 문장에 정보를 묻는 낱말(후유증·보험·보상·합의·등록·처리)이 있으면 제외
  /^(?!.*(후유증|보험|보상|합의|등록|처리)).*교통\s*사고/,
  /낙상(?!\s*(예방|방지))/,
  // 찔림: 가시·바늘 같은 가벼운 것은 제외, 칼·흉기·누가 없는 「찔렸어요」도 119
  /^(?!.*(가시|바늘|압정|핀에|못에|유리|연필|포크|젓가락|장미|침에)).*찔(렸|려|린|렀)/,
  // 「어지럽다」 한 낱말은 흔해서 119를 띄우지 않는다(기존 기준: 아파서 「못」 하는 수준). 못 서고 쓰러질 만큼·토하거나 숨이 찰 때만
  /(어지럽|어지러|현기증)\S{0,4}\s*(쓰러|토|구토|숨|가슴|못\s*(서|걷|일어|움직))|(쓰러질|토할|숨이?\s*차|가슴이?\s*답답)\S{0,6}\s*(어지럽|어지러|현기증)/,
  /호흡\s*(곤란|이상)|숨막|의식(을|이)?\s*(잃|없|불명|희미)|의식불명/,
  /응급|심정지|심장(이|을)?\s*(멈|마비|아파)|경련|발작|기절|구급차|위급/,
  // 119는 숫자 경계로만(「1119번 버스」「서양로 112」 제외)
  /(?<![\d로길]\s*)119(?!\d|\s*번\s*(버스|노선|지선|간선))/,
  /(가슴|배|머리)(가|이)?\s*(너무\s*)?(아파서\s*못|찢어)/,
]
const THREAT = [
  /따라(와|오|온|다니|붙)|쫓아(와|오|온|다니)/,
  /위협(?!\s*(이|은|이란)?\s*(되|적|요소|요인|될))|협박|폭행|폭력|때리|때려|맞았|맞고\s*있|스토킹|스토커|성추행|추행|성폭|납치|도둑/,
  // 강도는 사람(강도예요·강도를 만났어요)만. 「경사 강도」 같은 세기는 제외
  /강도(예요|에요|입니다|야|다)(?![가-힣])|강도\s*(를|에게|한테|가|로부터)?\s*(만났|당했|당한|당할|나타|들어|쫓|따라)/,
  /(칼|흉기|누가|누군가).{0,6}찔(렸|려|린|렀)/,
  /칼\s*(을\s*)?(든|들고|들었|가지고|휘두|꺼내|꺼냈)|흉기|칼부림|칼로\s*(위협|찌)/,
  /(범죄|폭력)(를|에)?\s*(당|피해)/,
  /(?<![\d로길]\s*)112(?!\d|\s*번\s*(버스|노선|지선|간선))/,
]
const TOILET = [/화장실.{0,8}급(해|한|하|히|합)/, /급(해|한|하|히)\S{0,6}화장실/, /(소변|오줌|대변|똥)(이|을|가)?\s*(마려|급|참)/, /화장실\S{0,4}(참을\s*수\s*없|못\s*참)/]
const RAIN = [
  /(^|\s)비(가|도|는)?\s*(너무|많이|엄청|쏟아|퍼부|세게|심하|무섭)/,
  /폭우|호우|장대비|장마|침수|홍수|태풍|물(이|에)\s*(차|잠|넘|찼)/,
]
const HOT = [
  /(너무|많이|엄청|진짜|되게)\s*더(워|운|웠)/,
  /폭염|무더위|열사병|찜통|열대야|더위\s*(먹|때문)|더워서\s*(쓰러|어지|힘들|죽)/,
]

const hit = (res: RegExp[], text: string) => res.some((re) => re.test(text))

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
