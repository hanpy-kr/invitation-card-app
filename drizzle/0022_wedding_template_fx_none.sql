-- 결혼 표지 템플릿(1 · 2 · 3안)이 떨어지는 효과를 지원하게 되면서(premium-tryout), 지금까지 무시되던
-- 저장값(새 결혼 초대장의 기본값 petal)이 하객 화면에 갑자기 나타나지 않게 effect를 '없음'으로 맞춘다.
-- 하객이 지금까지 본 모습 그대로이며, 스키마 변경 · 삭제가 아니다. (봉투 intro는 결혼 템플릿에서 쓰지 않음)
UPDATE "blocks"
SET "config" = "config" || '{"effect":"none"}'::jsonb
WHERE "type" = 'cover'
  AND "config"->>'layout' = 'template'
  AND "config"->>'template' IN ('a', 'b', 'c')
  AND "config"->>'effect' IS DISTINCT FROM 'none';
