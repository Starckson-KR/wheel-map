# 질문 흐름 묶음 형식 (data/flows)

앱이 받을 만한 질문을 미리 정해 둔 묶음이다. 검사: `node scripts/check_flows.mjs` (문제가 있으면 종료 코드 1).
화면에는 확인일·만료일·출처 확인 줄을 보이지 않는다(JSON 안에서만 쓴다). 만료된 노드는 앱이 건너뛰고 엔진으로 보낸다.

## 파일
- `sources.json`: 출처로 써도 되는 공식 도메인. `domain`, `name`(그 사이트 첫 화면 제목 기준), `agency`(어느 기관인지), `opened`(직접 열어 본 곳).
- `<주제>.json`: 주제 한 개. 지금은 `hospital.json`, `mobility.json`.

## 주제 파일 모양
```
{
  "topic": "hospital",
  "title": "병원·약국",
  "checkedAt": "2026-12-02",
  "flows": [ 흐름, ... ],      // 질문 꼴 6~8개
  "nodes": { "<노드id>": 노드, ... }   // 파일 안에서 흐름끼리 노드를 같이 쓸 수 있다
}
```

### 흐름(질문 꼴)
```
{
  "id": "hosp_night_hospital",        // 모든 파일에서 유일
  "emergency": true,                  // 선택. 응급이 섞일 수 있는 질문. 앱이 119 버튼을 고정으로 보여 줌(흐름에는 119를 쓰지 않는다)
  "askForms": ["북구에 24시간 하는 병원", ...],   // 질문 말투 변형 3개 이상. 앱이 글자 짝 점수로 견줌
  "needs": {
    "question": "어떤 경우예요?",     // 60자 이하, 해요체, ?로 끝남. 개인정보(주소·증상 자유 서술)를 묻지 않는다
    "options": [ { "label": "지금 응급이에요", "next": "h_er" }, ... ]   // 2~4개, label 20자 이하
  }
}
```
꼬리 질문은 한 번만 한다. 선택지를 누르면 `next` 노드로 간다(AI 호출 없음).

### 노드(끝 칸)
종류는 셋이다.

1. 답 칸(기본)
```
{
  "label": "북구 달빛어린이병원",     // 20자 이하. 다른 노드의 followups 칩 글로도 쓴다
  "answer": "…해요. …해요.",          // 해요체, 3문장 이내
  "sources": [ { "name": "<sources.json의 name>", "url": "https://…", "quote": "페이지 원문 그대로 짧게(260자 이하)" } ],
  "actions": [ { "id": "call", "phone": "062-…" }, { "id": "route", "to": "병원 이름" }, { "id": "facilities" } ],
  "followups": ["다른 노드 id", ...],  // 3개 이하. 답 아래 칩
  "confirmedAt": "2026-12-02",
  "expiresAt": "2026-12-16"           // 전화·시각·요금(원)이 든 답은 확인일 +14일 이내, 제도 설명은 +60일 이내
}
```
2. 앱 칸: `"kind": "app"`. 앱이 가진 자료로 답하는 칸. `answer`·`sources`는 비우고 `actions`만 둔다(예: 편의시설 지도). 앱에 아직 맞는 버튼이 없으면 `actions`를 비우고 `"action_needed": "rain_map"` 같은 영문 id만 남긴다(다른 팀원이 버튼을 만들 때 쓰는 표시).
3. 엔진 칸: `"fallback": "engine"`. 공식 근거를 못 찾은 칸. `answer`·`sources`·`actions`를 모두 비우고, 앱이 AI 엔진으로 보낸다.

## 검사 항목(check_flows.mjs)
1. 답의 전화번호는 출처 `quote`에 글자 그대로 있어야 한다. 그 밖의 숫자(시각·금액·퍼센트·연도 등)는 `quote` 안에 같은 수가 있어야 한다(2019는 「19.」로도 인정). `call` 버튼 번호도 `quote`에 있어야 한다. 「062) 613-6943」처럼 괄호 표기는 「062-613-6943」으로 맞춰 견준다.
2. 출처 URL의 도메인이 `sources.json` 안이어야 하고, `name`이 그 목록의 name과 같아야 한다.
3. 선택지 2~4개·각 20자 이하, 질문 60자 이하, 노드 label 20자 이하, followups 3개 이하, askForms 3개 이상, 질문 꼴 6~8개.
4. 답은 모든 문장이 해요체로 끝나고 3문장 이내. 답에 「119」를 쓰지 않는다.
5. `expiresAt`이 지났으면 실패. 확인일~만료일 간격이 위 규칙(14일/60일)을 넘으면 실패. `confirmedAt`이 오늘 뒤여도 실패.
6. id 연결: 선택지 `next`·`followups`가 `nodes`에 있어야 하고, 어디서도 안 쓰는 노드는 실패. 흐름 id 중복·`fallback`/`kind` 값 오류도 실패.
- 바로 하기 버튼은 앱에 있는 것만: call, route, bus, facilities, report_new, my_reports, agency, benefits(`src/lib/aiSearch/chat.ts`의 `actionTarget`).
- 검사는 오프라인이다. 근거 구절이 지금도 페이지에 있는지는 갱신할 때 다시 열어 사람이(또는 팀원이) 확인한다.

## 갱신
- 만료가 다가오면(14일 항목은 매 2주) 출처 페이지를 다시 열어 `quote`를 확인하고 `confirmedAt`·`expiresAt`을 새로 쓴다.
