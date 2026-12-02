// 실행: node --import ./scripts/registerTs.mjs --test tests/quickPath.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { needsOutsideApp } from '../src/lib/aiSearch/outsideApp.ts'
import { quickKinds, quickTargets } from '../src/lib/aiSearch/quickPath.ts'
import { appFollowups } from '../src/lib/aiSearch/appFollow.ts'
import { shouldUseEngine } from '../src/lib/aiSearch/chat.ts'
import type { Understood } from '../src/lib/aiSearch/client.ts'
import type { AskAnswer } from '../src/lib/aiSearch/knowledge.ts'

// ---------- 앱 자료가 답하지 못하는 조건 ----------
const YES = [
  '북구에 24시간 하는 병원', '24시 약국 알려줘요', '밤에도 문 연 병원', '야간 진료하는 병원', '새벽에 여는 약국',
  '주말에 하는 병원', '일요일에 문 여는 약국', '공휴일 진료 병원', '휴일에도 하는 소아과', '지금 문 연 약국',
  '지금 영업하는 식당', '병원 진료 시간 알려줘요', '약국 영업시간이 어떻게 돼요', '몇 시까지 하는 병원이에요', '심야 약국 있어요',
  '응급실 있는 병원', '아이가 아파요 병원 어디예요', '애가 열이 나는데 갈 수 있는 병원', '급하게 병원 가야 해요', '밤 11시에 여는 편의점',
  '저상버스 막차 시간', '추석 연휴에 하는 병원',
]
const NO = [
  '엘리베이터 있는 병원', '화장실 있는 카페', '경사로 있는 식당', '휠체어로 갈 수 있는 약국', '북구에 있는 병원',
  '문턱 없는 마트', '장애인 주차장 있는 병원', '무등시장 근처 식당', '상품권 쓸 수 있는 가게', '편의점 알려줘요',
  '근처 학교 경사로', '대피소 어디 있어요', '엘베 있는 주민센터', '카페 어디 있어요', '병원 장애인 화장실',
  '휠체어 충전 가능한 곳', '북구청 가는 길', '저상버스 정류장', '보조기기 수리비 지원',
]
test('조건 판별: 앱 자료가 못 답하는 조건이 있으면 true (22개)', () => {
  for (const q of YES) assert.equal(needsOutsideApp(q), true, q)
})
test('조건 판별: 조건 없는 장소 질문은 false (19개)', () => {
  for (const q of NO) assert.equal(needsOutsideApp(q), false, q)
})

const ai = (topic: string, question: string): Understood => ({ intent: 'ask', slots: { topic }, source: 'ai', candidates: [], question })
const found = (topic: AskAnswer['topic']): AskAnswer => ({ topic, cards: [], total: 3, go: [], found: true })
test('shouldUseEngine: 병원 24시간은 엔진, 시간 없는 병원은 앱, 화장실 24시간은 앱', () => {
  assert.equal(shouldUseEngine(ai('facility', '북구에 24시간 하는 병원'), found('facility')), true)
  assert.equal(shouldUseEngine(ai('facility', '엘리베이터 있는 병원'), found('facility')), false)
  assert.equal(shouldUseEngine(ai('toilet', '24시간 여는 화장실'), found('toilet')), false)
  assert.equal(shouldUseEngine(ai('voucher', '야간에 하는 식당 가맹점'), found('voucher')), true)
  assert.equal(shouldUseEngine(ai('bus', '저상버스 막차 시간'), found('bus')), true)
})

// ---------- 급할 때 바로 ----------
const EMERGENCY = [
  '쓰러졌어요 도와주세요', '사람이 쓰러졌어요', '엄마가 쓰러지셨어요', '다쳤어요', '친구가 다쳤어요 어떡해요',
  '피가 나요', '피가 많이 나요', '숨을 못 쉬어요', '숨이 안 쉬어져요', '의식이 없어요',
  '의식을 잃었어요', '응급 상황이에요', '응급해요', '심장이 멈춘 것 같아요', '경련을 일으켜요', '발작해요', '구급차 불러야 해요', '119 불러주세요',
]
const THREAT = [
  '누가 따라와요', '누가 쫓아와요', '낯선 사람이 따라오고 있어요', '위협을 받고 있어요', '협박당했어요',
  '폭행당했어요', '맞고 있어요', '스토킹 당하고 있어요', '스토커가 있어요', '성추행 당했어요', '강도예요', '납치당할 것 같아요', '범죄를 당했어요', '112 불러주세요',
]
const TOILET = ['화장실 급해요', '화장실이 급해요', '급한데 화장실', '급해요 화장실 어디예요', '소변이 마려워요', '오줌 마려워요', '화장실 못 참겠어요', '화장실이 너무 급한데']
const RAIN = ['비가 너무 많이 와요', '비가 많이 와요', '비 많이 와요', '폭우가 쏟아져요', '장마라서 힘들어요', '침수됐어요', '길에 물이 차올라요', '태풍이 와요', '비가 엄청 와요']
const HOT = ['너무 더워요', '날씨가 너무 더워요', '엄청 더워요', '폭염이에요', '무더위 때문에 힘들어요', '열사병 걸릴 것 같아요', '더워서 쓰러질 것 같아요']

test('급할 때: 응급은 119, 위협은 112, 화장실·비·더위 판별 (맞는 예)', () => {
  for (const q of EMERGENCY) assert.ok(quickKinds(q).includes('emergency'), `응급 ${q}`)
  for (const q of THREAT) assert.ok(quickKinds(q).includes('threat'), `위협 ${q}`)
  for (const q of TOILET) assert.ok(quickKinds(q).includes('toilet'), `화장실 ${q}`)
  for (const q of RAIN) assert.ok(quickKinds(q).includes('rain'), `비 ${q}`)
  for (const q of HOT) assert.ok(quickKinds(q).includes('hot'), `더위 ${q}`)
})

const NONE = [
  '화장실 어디 있어요', '화장실 있는 카페', '24시간 여는 화장실', '기저귀 교환대 있는 화장실', '저상버스 언제 와요',
  '택시 신청 방법', '휠체어 수리비가 너무 비싸요', '보조기기 지원 알려줘요', '북구청 전화번호', '비 오는 날 가볼 만한 곳',
  '길찾기 해줘요', '엘리베이터 있는 병원', '제보하고 싶어요', '내 제보 보여줘요', '활동지원 신청 어떻게 해요',
  '더운 날 가볼 만한 곳', '따뜻한 곳 알려줘요', '장애인 주차 표지 발급', '오늘 날씨 어때요', '비교적 가까운 병원',
  '편의시설 지도 보여줘요', '맞춤 혜택 알려줘요', '피로가 쌓여요', '도착 시간이 늦어요',
]
test('급할 때: 상황이 아닌 질문은 카드가 안 뜬다 (24개)', () => {
  for (const q of NONE) assert.deepEqual(quickKinds(q), [], q)
})

// 12/2 코드 검수: 119·112는 숫자 경계로만, 오탐 막기, 놓친 응급 더하기
const FALSE_ALARM = [
  '1119번 버스 어디 있어요', '서양로 112 가는 길', '북구 서양로112번길', '119번 버스 저상버스예요', '1112번 버스 시간', '경사 강도가 센 곳 피하고 싶어요',
  '경사로 강도 기준이 뭐예요', '위협이 되는 장애물 신고', '위협이 되는 장애물이 있어요', '쓰러진 가로수 때문에 길이 막혔어요', '가로수가 쓰러져 있어요',
  '나무가 쓰러져서 길이 막혔어요', '쓰러진 간판 신고', '낙상 예방 교육', '어지러운 길 구조', '어지러워요',
]
test('급할 때: 버스 번호·주소·세기·물건 얘기는 119·112가 안 뜬다', () => {
  for (const q of FALSE_ALARM) assert.deepEqual(quickKinds(q), [], q)
})
// 12/2 검수자 지적: 거짓 음성은 넓게 잡고, 주소·번호·물건·정보 질문 같은 눈에 띄는 거짓 양성만 막는다
const R2_YES_119 = [
  '119 불러 주세요', '119', '넘어져서 못 일어나요', '넘어졌는데 못 일어나겠어요', '숨 쉴 수 없어요', '숨을 쉴 수가 없어요', '호흡이 힘들어요', '피를 토해요', '차에 치였어요',
  '휠체어가 쓰러졌어요', '할머니가 쓰러졌어요', '사람이 쓰러졌어요', '교통사고', '교통사고!', '교통사고 났어요', '교통사고 당했어요', '방금 교통사고',
  '칼에 찔렸어요', '찔렸어요', '흉기에 찔려 피가 나요', '누가 칼로 찔러서', '칼로 찔렀어요', '어지럽고 토할 것 같아요', '어지러워서 못 서겠어요', '어지러워서 숨이 막혀요',
]
const R2_YES_112 = ['112에 신고', '112요', '집에 강도가 들었어요', '강도 들었어요', '강도 신고', '강도가 있어요', '경찰 불러줘', '경찰에 신고', '위협적인 사람이 있어요', '누가 칼로 찔러서', '칼로 찔렀어요', '칼에 찔렸어요']
const R2_NO = [
  '119번길', '119 번길', '119호', '119번지', '112동', '112번지', '062-112-1234', '112-3', '국도 119호선', '119 번 버스', '1119번 버스', '서양로 112',
  '경사 강도가 세요', '경사로 기울기 강도', '가로수 두 그루가 쓰러졌어요', '가로수가 길에 쓰러져 있어요', '쓰러진 신호등', '쓰러진 볼라드', '쓰러진 가로등', '전동휠체어가 쓰러졌어요 사람은 괜찮아요',
  '교통사고 후유증 장애 등록', '교통사고 보험 처리 방법', '교통사고 환자 입원 병원', '교통사고 다발 지역', '교통사고 예방', '교통사고 통계', '교통사고 장애 혜택',
  '가시에 찔렸어요', '누가 가시에 찔렸대요', '양심에 찔려요', '주사에 찔렸어요', '선인장에 찔렸어요', '나뭇가지에 찔렸어요',
  '어지러운데 토요일에 진료하는 병원', '어지럽고 토요일에 하는 병원', '어지러워요 숨은 괜찮아요', '낙상 위험', '낙상 예방',
]
// 두 번째 검수: 물건이 주어일 때만 제외, 어지럼 간격, 교통사고 지금 말, 화재, 가슴 통증
const R3_YES_119 = [
  '자전거 타다 쓰러졌어요', '신호등 앞에서 쓰러졌어요', '나무 옆에서 쓰러졌어요', '나무에 부딪혀 쓰러졌어요', '화분 옆에 쓰러졌어요', '버스 정류장 간판 옆에서 쓰러졌어요', '쓰러졌어요 간판에 부딪혀서',
  '어지럽고 속이 울렁거려 토할 것 같아요', '어지럽고 토가 나올 것 같아요',
  '교통사고 났는데 보험 어떻게 해요', '교통사고 났어요 보험사 번호',
  '불이 났어요', '불났어요', '불이야', '화재가 났어요', '화재 발생',
  '가슴이 아파요', '가슴이 아파요 심장', '가슴 통증',
]
const R3_NO = [
  '가로수 두 그루가 쓰러졌어요', '가로수가 길에 쓰러져 있어요', '쓰러진 신호등', '쓰러진 볼라드', '쓰러진 자전거가 인도를 막아요', '전동휠체어가 쓰러졌어요 사람은 괜찮아요',
  '어지러운데 토요일에 진료하는 병원', '어지러워요 숨은 괜찮아요', '교통사고 보험 처리 방법', '교통사고 후유증 장애 등록',
  '화재 예방', '화재 보험', '불 꺼진 화장실', '불이 안 켜져요', '햇빛 강도',
]
test('급할 때(두 번째 검수): 119가 떠야 하는 문장', () => {
  for (const q of R3_YES_119) assert.ok(quickKinds(q).includes('emergency'), `119 ${q}`)
  assert.ok(quickKinds('휠체어가 쓰러졌어요').includes('emergency'))
})
test('급할 때(두 번째 검수): 안 떠야 하는 문장', () => {
  for (const q of R3_NO) {
    const k = quickKinds(q)
    assert.ok(!k.includes('emergency') && !k.includes('threat'), `${q} → ${k}`)
  }
})

test('급할 때(검수자 지적): 119·112가 떠야 하는 문장', () => {
  for (const q of R2_YES_119) assert.ok(quickKinds(q).includes('emergency'), `119 ${q}`)
  for (const q of R2_YES_112) assert.ok(quickKinds(q).includes('threat'), `112 ${q}`)
  for (const q of ['누가 칼로 찔러서', '칼로 찔렀어요', '칼에 찔렸어요', '흉기에 찔려 피가 나요']) assert.deepEqual(quickKinds(q).sort(), ['emergency', 'threat'], q)
})
test('급할 때(검수자 지적): 주소·번호·물건·정보 질문은 안 뜬다', () => {
  for (const q of R2_NO) {
    const k = quickKinds(q)
    assert.ok(!k.includes('emergency') && !k.includes('threat'), `${q} → ${k}`)
  }
})

test('급할 때: 놓쳤던 응급(숨쉬기·교통사고·낙상·어지러움)은 119, 칼 든 사람은 112', () => {
  for (const q of ['숨쉬기가 힘들어요', '숨쉬기가 너무 힘들어요', '숨 쉬기가 힘들어요', '교통사고가 났어요', '교통 사고 났어요', '낙상했어요', '할머니가 낙상하셨어요', '어지러워서 못 서겠어요', '어지러워서 쓰러질 것 같아요', '어지럽고 토할 것 같아요'])
    assert.ok(quickKinds(q).includes('emergency'), `응급 ${q}`)
  for (const q of ['칼 든 사람이 있어요', '칼을 들고 있어요', '흉기를 든 사람이에요']) assert.ok(quickKinds(q).includes('threat'), `위협 ${q}`)
  for (const q of ['교통사고', '교통사고 났어요', '교통사고 당했어요']) assert.deepEqual(quickKinds(q), ['emergency'], q)
  for (const q of ['교통사고 후유증 장애 등록', '교통사고 보험 처리 방법', '교통사고 합의 보상']) assert.deepEqual(quickKinds(q), [], q)
  for (const q of ['칼에 찔렸어요', '흉기에 찔려 피가 나요']) assert.deepEqual(quickKinds(q).sort(), ['emergency', 'threat'], q)
  assert.deepEqual(quickKinds('찔렸어요'), ['emergency'])
  assert.deepEqual(quickKinds('가시에 찔렸어요'), [])
  assert.deepEqual(quickKinds('119 불러주세요'), ['emergency'])
  assert.deepEqual(quickKinds('112에 신고할게요'), ['threat'])
  assert.deepEqual(quickKinds('강도를 만났어요'), ['threat'])
  assert.deepEqual(quickKinds('칼 든 사람이 쫓아와요 다쳤어요').sort(), ['emergency', 'threat'])
})

test('급할 때: 버튼 모양(119·112만, 화장실·비·더위는 지도 칩)', () => {
  const [a] = quickTargets('쓰러졌어요')
  assert.equal(a.href, 'tel:119')
  assert.equal(a.tone, 'alert')
  assert.equal(quickTargets('누가 따라와요')[0].href, 'tel:112')
  assert.equal(quickTargets('화장실 급해요')[0].hash, '#/map?layer=chip-toilet')
  assert.equal(quickTargets('비가 너무 많이 와요')[0].hash, '#/map?layer=chip-rain')
  assert.equal(quickTargets('너무 더워요')[0].hash, '#/map?layer=chip-hot')
  const hrefs = ['쓰러졌어요 따라와요 화장실 급해요 비가 많이 와요 너무 더워요'].flatMap(quickTargets).map((t) => t.href).filter(Boolean)
  assert.deepEqual(hrefs.sort(), ['tel:112', 'tel:119'])
  // 응급실 운영 시간은 119 카드가 함께 떠도 해가 없다(판단: 낱말 「응급」으로 본다)
  assert.deepEqual(quickKinds('응급실 운영 시간'), ['emergency'])
})

// ---------- 앱 카드 뒤 꼬리 칩 ----------
const app = (topic: AskAnswer['topic'], slots: Understood['slots'] = {}, intent: Understood['intent'] = 'ask', found = true) => ({
  r: { intent, slots, source: 'ai', candidates: [], question: '' } as Understood,
  ans: { topic, cards: [], total: 1, go: [], found } as AskAnswer,
})
test('앱 카드 칩: 종류별 고정 표', () => {
  assert.deepEqual(appFollowups(app('toilet'), '화장실 어디 있어요'), ['24시간 여는 화장실', '기저귀 교환대 있는 화장실', '가는 길 알려줘요'])
  assert.deepEqual(appFollowups(app('facility', { query: '병원' }), '병원'), ['휠체어로 갈 수 있는 병원', '가는 길 알려줘요'])
  assert.deepEqual(appFollowups(app('facility'), '식당'), ['가는 길 알려줘요'])
  assert.deepEqual(appFollowups(app('voucher', { query: '식당' }), '식당'), ['휠체어로 들어갈 수 있는 식당 가맹점', '가는 길 알려줘요'])
  assert.equal(appFollowups(app('bus'), '버스').length, 2)
  assert.deepEqual(appFollowups(app('toilet'), '24시간 여는 화장실'), ['기저귀 교환대 있는 화장실', '가는 길 알려줘요']) // 방금 물은 문장은 뺀다
  assert.deepEqual(appFollowups(app('facility', {}, 'ask', false), '병원'), []) // 못 찾았으면 칩 없음
  assert.deepEqual(appFollowups(app(null, {}, 'weather'), '날씨'), [])
  for (const t of ['toilet', 'facility', 'voucher', 'bus'] as const) assert.ok(appFollowups(app(t, { query: '병원' }), 'x').length <= 3)
})
