-- AI 답변(POST /answer, 유료) 하루 상한용 카운터. day는 한국 시간(UTC+9) 날짜 YYYY-MM-DD, n은 그날 모델을 부른 횟수(개인 자료 아님).
CREATE TABLE answer_daily (
  day TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
