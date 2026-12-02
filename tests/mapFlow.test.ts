// 실행: node --import ./scripts/registerTs.mjs --test tests/mapFlow.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chooseRole, exactMatch, goBack, homeFlow, makeAutoRun, makeOnce, nameFirst, openSearch, pairIdOf, pickPair, pickPlace, routeFlow, routeKey, routeView, samePlace, setFrom, shortPlace, setQuery, stopAuto, swapEnds, type Flow } from '../src/lib/routing/mapFlow.ts'
import { obstacleKey } from '../src/lib/routing/obstacles.ts'
import type { Obstacle } from '../src/lib/routing/engine.ts'
import type { DemoPair, Place } from '../src/lib/routing/provider.ts'

const PAIRS = (JSON.parse(readFileSync(new URL('../data/routes/demoPairs.json', import.meta.url), 'utf8')) as { pairs: DemoPair[] }).pairs
const A: Place = { name: '가', lat: 35.1, lng: 126.9 }
const B: Place = { name: '나', lat: 35.2, lng: 126.8 }
const screens = (f: Flow) => [...f.back.map((v) => v.screen), f.view.screen].join('>')

test('검색 목록에서 장소를 고르면 장소 시트, 목록은 앞 상태로 남지 않는다', () => {
  const f = pickPlace(openSearch(homeFlow(), 'place'), A)
  assert.equal(screens(f), 'home>place')
  assert.equal(f.view.place, A)
  assert.equal(screens(goBack(f)), 'home')
})

test('장소를 다시 골라도 장소 시트는 하나', () => {
  const f = pickPlace(openSearch(pickPlace(openSearch(homeFlow(), 'place'), A), 'place', { q: '나' }), B)
  assert.equal(screens(f), 'home>place')
  assert.equal(f.view.place, B)
})

test('도착: 출발을 모르면 start, 위치를 스스로 채우면 start를 건너뛰고 route', () => {
  const place = pickPlace(openSearch(homeFlow(), 'place'), A)
  const start = chooseRole(place, 'to')
  assert.equal(screens(start), 'home>place>start')
  const auto = setFrom(start, B, true)
  assert.equal(screens(auto), 'home>place>route')
  assert.deepEqual([auto.view.from, auto.view.to], [B, A])
  assert.equal(screens(goBack(auto)), 'home>place')
})

test('출발을 직접 고르면 ×가 start → place → home으로 한 칸씩 돌아간다', () => {
  let f = setFrom(chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'to'), B)
  const seen = [screens(f)]
  for (let i = 0; i < 4; i++) seen.push(screens((f = goBack(f))))
  assert.deepEqual(seen, ['home>place>start>route', 'home>place>start', 'home>place', 'home', 'home'])
})

test('start의 「직접 적기」: 출발 목록에서 고르면 route, ×면 start로', () => {
  const start = chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'to')
  const list = openSearch(start, 'from')
  assert.equal(screens(goBack(list)), 'home>place>start')
  const r = pickPlace(list, B)
  assert.equal(screens(r), 'home>place>start>route')
  assert.deepEqual([r.view.from, r.view.to], [B, A])
})

test('「출발」을 누르면 도착 목록, 고르면 그 출발을 들고 route', () => {
  const list = chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'from')
  assert.equal(list.view.want, 'to')
  const r = pickPlace(list, B)
  assert.equal(screens(r), 'home>place>route')
  assert.deepEqual([r.view.from, r.view.to], [A, B])
})

test('start·route에서 도착을 바꿔도 같은 화면에서 바뀐다', () => {
  const start = chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'to')
  const s2 = pickPlace(openSearch(start, 'to', { q: 'x' }), B)
  assert.equal(screens(s2), 'home>place>start')
  assert.equal(s2.view.to, B)
  const route = setFrom(start, B)
  const C: Place = { name: '다', lat: 35, lng: 127 }
  const r2 = pickPlace(openSearch(route, 'from'), C)
  assert.equal(screens(r2), 'home>place>start>route')
  assert.deepEqual([r2.view.from, r2.view.to], [C, A])
})

test('검색 목록이 위에 떠 있는 동안 길 결과는 남아 있다(다른 화면에서는 없다)', () => {
  const route = setFrom(chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'to'), B)
  assert.equal(routeView(openSearch(route, 'from')), route.view)
  assert.equal(routeView(route), route.view)
  assert.equal(routeView(goBack(route)), null)
  assert.equal(routeView(homeFlow()), null)
})

test('추천 경로는 바로 route, × 한 번이면 처음', () => {
  for (const f of [homeFlow(), openSearch(homeFlow(), 'place')]) {
    const r = pickPair(f, PAIRS[0])
    assert.equal(screens(r), 'home>route')
    assert.equal(pairIdOf(r.view.from, r.view.to, PAIRS), PAIRS[0].id)
    assert.equal(screens(goBack(r)), 'home')
  }
})

test('출발·도착 바꾸기: route에서만, 두 번이면 처음 시연 경로로 돌아온다', () => {
  const r = pickPair(homeFlow(), PAIRS[1])
  const s = swapEnds(r)
  assert.deepEqual([s.view.from, s.view.to], [r.view.to, r.view.from])
  assert.equal(pairIdOf(s.view.from, s.view.to, PAIRS), null)
  const back = swapEnds(s)
  assert.equal(pairIdOf(back.view.from, back.view.to, PAIRS), PAIRS[1].id)
  assert.equal(swapEnds(homeFlow()).view.screen, 'home')
})

test('바꾼 뒤 ×로 돌아간 화면들도 바뀐 도착을 보인다', () => {
  let f = swapEnds(setFrom(chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'to'), B))
  assert.deepEqual([f.view.from, f.view.to], [A, B])
  f = goBack(f)
  assert.deepEqual([f.view.screen, f.view.to, f.view.from], ['start', B, null])
  f = goBack(f)
  assert.deepEqual([f.view.screen, f.view.place], ['place', B])
  assert.equal(goBack(f).view.screen, 'home')
  // 두 번 바꾸면 처음 그대로
  const once = setFrom(chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'to'), B)
  assert.deepEqual(swapEnds(swapEnds(once)), once)
})

test('질문의 답·홈에서 길찾기: 도착 말이 있으면 자동 고르기 목록, × 한 번이면 답(처음)으로', () => {
  const f = routeFlow(homeFlow(), '북구청')
  assert.deepEqual([f.view.screen, f.view.want, f.view.q, f.view.auto], ['search', 'to', '북구청', true])
  assert.equal(screens(pickPlace(f, A)), 'home>start')
  assert.equal(screens(goBack(pickPlace(f, A))), 'home')
  assert.equal(routeFlow(homeFlow(), null).view.auto, false)
})

test('출발 말까지 들고 왔으면 도착을 고른 뒤 출발 목록이 이어진다', () => {
  const f = pickPlace(routeFlow(homeFlow(), '북구청', '전남대'), A)
  assert.equal(screens(f), 'home>start>search')
  assert.deepEqual([f.view.want, f.view.q, f.view.auto], ['from', '전남대', true])
  const r = pickPlace(f, B)
  assert.equal(screens(r), 'home>start>route')
  assert.equal(screens(goBack(f)), 'home>start')
})

test('글자를 고치거나 못 찾으면 자동 고르기를 멈춘다', () => {
  const f = routeFlow(homeFlow(), '북구청')
  assert.equal(setQuery(f, '북구').view.auto, false)
  assert.equal(stopAuto(f).view.auto, false)
  assert.equal(setQuery(homeFlow(), 'x').view.q, '')
})

test('늦게 온 위치는 이미 다른 화면이면 버린다', () => {
  assert.equal(screens(setFrom(pickPlace(openSearch(homeFlow(), 'place'), A), B, true)), 'home>place')
})

test('자동 찾기: 둘 다 정해지면 한 번, 같은 길은 또 찾지 않고, 바뀌면 다시 한 번', () => {
  const run = makeAutoRun()
  assert.equal(run(routeKey(A, null)), false)
  assert.equal(run(routeKey(A, B)), true)
  assert.equal(run(routeKey(A, B)), false)
  assert.equal(run(routeKey(B, A)), true)
  assert.equal(run(null), false)
  assert.equal(run(routeKey(B, A)), true)
})

test('이름이 똑같은 곳이 하나일 때만 자동으로 고른다', () => {
  const n = (place_name: string) => ({ place_name })
  assert.equal(exactMatch('북구청', [n('광주광역시 북구청'), n('북구청 주차장')])?.place_name, '광주광역시 북구청')
  assert.equal(exactMatch('북구청', [n('북구청'), n('북구청')]), null)
  assert.equal(exactMatch('병원', [n('전남대병원')]), null)
  assert.equal(exactMatch('', [n('북구청')]), null)
  assert.equal(exactMatch('광주역', [n('광주역')])?.place_name, '광주역')
  assert.equal(shortPlace('전남광주통합특별시 북구청'), '북구청')
  assert.equal(shortPlace('광주광역시청'), '광주광역시청')
})

test('시 이름은 뒤에 빈칸이 있거나 구 이름이 이어질 때만 뗀다', () => {
  for (const n of ['광주광역시립도서관', '광주광역시의회', '광주광역시동물보호소', '광주광역시', '광주광역시 ']) assert.equal(shortPlace(n), n)
  assert.equal(shortPlace('광주광역시북구청'), '북구청')
  assert.equal(shortPlace('광주광역시광산구청'), '광산구청')
  assert.equal(shortPlace('전남광주통합특별시북구보건소'), '북구보건소')
  assert.equal(shortPlace('광주광역시 동물보호소'), '동물보호소')
})

test('검색 목록: 이름이 같은 곳 → 검색어로 시작하는 곳 → 나머지(시작하는 묶음 안은 짧은 이름 먼저)', () => {
  const n = (place_name: string) => ({ place_name })
  const got = nameFirst('북구청', ['북구청 주차장', '한국은행 북구청점', '전남광주통합특별시 북구청', '북구청 별관', '카페 북구청', '북 구청'].map(n)).map((x) => x.place_name)
  assert.deepEqual(got, ['전남광주통합특별시 북구청', '북 구청', '북구청 별관', '북구청 주차장', '한국은행 북구청점', '카페 북구청'])
  assert.equal(nameFirst('광주광역시 북구청', [n('북구청 주차장'), n('북구청')])[0].place_name, '북구청')
  assert.equal(nameFirst('광주 북구청', [n('광주북구청우체국'), n('북구청')])[0].place_name, '북구청')
  // 똑같은 이름이 없으면 검색어로 시작하는 곳 중 이름이 짧은 곳이 앞(길이가 같으면 지금 순서)
  const jnu = nameFirst('전남대학교', ['전남대학교 정문 주차장', '전남대학교병원', '한국은행 전남대학교점', '전남대학교 후문', '전남대학교 용봉캠퍼스'].map(n)).map((x) => x.place_name)
  assert.deepEqual(jnu, ['전남대학교병원', '전남대학교 후문', '전남대학교 정문 주차장', '전남대학교 용봉캠퍼스', '한국은행 전남대학교점'])
  assert.deepEqual(nameFirst('  ', [n('나'), n('가')]).map((x) => x.place_name), ['나', '가'])
})

test('들고 온 출발 말은 처음으로 돌아오거나 추천 경로를 고르면 버린다(다음 장소의 「도착」이 옛 출발을 고르지 않는다)', () => {
  const carried = routeFlow(homeFlow(), '북구청', '전남대')
  const home = goBack(carried)
  assert.deepEqual([screens(home), home.fromQ], ['home', ''])
  const next = chooseRole(pickPlace(openSearch(home, 'place'), A), 'to')
  assert.equal(screens(next), 'home>place>start')
  const pair = pickPair(carried, PAIRS[0])
  assert.deepEqual([screens(pair), pair.fromQ], ['home>route', ''])
  // 목록을 고르는 동안에는 남아 있다
  assert.equal(pickPlace(carried, A).view.q, '전남대')
  assert.equal(pickPlace(carried, A).fromQ, '')
})

test('출발과 도착이 같은 곳이면 길로 가지 않고 도착을 다시 고른다', () => {
  const near: Place = { name: '가(입구)', lat: A.lat + 0.00001, lng: A.lng }
  assert.equal(samePlace(A, near), true)
  assert.equal(samePlace(A, B), false)
  const start = chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'to')
  for (const f of [pickPlace(openSearch(start, 'from'), near), setFrom(start, near)]) {
    assert.deepEqual([screens(f), f.view.want, f.view.to], ['home>place>start>search', 'to', null])
    assert.equal(screens(goBack(f)), 'home>place>start')
    assert.equal(screens(pickPlace(f, B)), 'home>place>start>route')
  }
  // 「출발」을 고른 곳을 도착으로 또 골라도 목록이 그대로 열려 있다
  const list = chooseRole(pickPlace(openSearch(homeFlow(), 'place'), A), 'from')
  const same = pickPlace(list, A)
  assert.deepEqual([screens(same), same.view.from, same.view.q], ['home>place>search', A, ''])
  // 스스로 채운 위치가 도착과 같으면 출발을 고르는 화면에 그대로
  assert.equal(setFrom(start, near, true), start)
})

test('자동 찾기: 같은 길을 다시 골랐을 때는 앞 결과가 실패·낡음일 때만 한 번 더', () => {
  const run = makeAutoRun()
  const k = routeKey(A, B)
  assert.equal(run(k), true)
  assert.equal(run(k, false), false)
  assert.equal(run(k, true), true)
  assert.equal(run(k), false)
  assert.equal(run(null, true), false)
})

test('저상버스로 들어온 첫 길은 한 번만 쓰이고, 길찾기를 닫으면 꺼진다', () => {
  const a = makeOnce(true)
  assert.deepEqual([a.take(), a.take()], [true, false])
  const b = makeOnce(true)
  b.drop()
  assert.equal(b.take(), false)
  assert.equal(makeOnce(false).take(), false)
})

test('장애요소 이름표: 순서는 상관없고, 늘거나 평가가 바뀌면 달라진다', () => {
  const o = (id: string, rating: Obstacle['rating']): Obstacle => ({ id, name: id, kind: 'point', impact: 'passage', rating, path: [[35.1, 126.9]], origin: 'seed' })
  const k = obstacleKey([o('a', 'X'), o('b', 'O')])
  assert.equal(obstacleKey([o('b', 'O'), o('a', 'X')]), k)
  assert.notEqual(obstacleKey([o('a', 'X'), o('b', 'O'), o('c', 'X')]), k)
  assert.notEqual(obstacleKey([o('a', 'O'), o('b', 'O')]), k)
})
