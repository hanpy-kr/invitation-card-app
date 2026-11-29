-- 결혼 표지 템플릿(1 · 2 · 3안)이 봉투 · 효과를 지원하게 되면서(premium-tryout), 지금까지 무시되던
-- 저장값(새 결혼 초대장의 기본값 seal · petal)이 하객 화면에 갑자기 나타나지 않게 '없음'으로 맞춘다.
-- 하객이 지금까지 본 모습 그대로이며, 스키마 변경 · 삭제가 아니다.
UPDATE "blocks"
SET "config" = "config" || '{"intro":"none","effect":"none"}'::jsonb
WHERE "type" = 'cover'
  AND "config"->>'layout' = 'template'
  AND "config"->>'template' IN ('a', 'b', 'c')
  AND ("config"->>'intro' IS DISTINCT FROM 'none' OR "config"->>'effect' IS DISTINCT FROM 'none');
