# dearday — 개발 지침

이 파일은 관리(기획) 세션이 관리합니다. 개발 세션은 이 파일을 직접 고치지 말고,
바꿀 필요가 있으면 `docs/PLAN.md`의 "질문" 섹션에 적어 주세요.

## 서비스 한 줄

dearday(디어데이) — 누구나 만들어 카톡 링크로 보내는 모바일 모임 초대장 웹 서비스.
1차 런칭 2026-11-03 완료(결혼 · 돌잔치 · 회식/동창회 · 기타). 2차 목표는 모임 기능으로 연말 시즌을 선점하는 것 —
송년회·신년회 · 청첩장 모임 · 생일 · 집들이를 더하고, 경쟁사에 없는 투표 · 명단 공개 · 회비 체크로 차별화.

- 만드는 사람: 카카오 로그인 → 행사 종류 선택 → 블록 편집 → 발행 → 카톡 공유 → 대시보드(응답 집계)
- 받는 사람(하객): 로그인 없이 `/i/[slug]` 열람 → 참석 응답 · 방명록 작성 · 지도 앱으로 길 찾기
- 기획서(결정 근거): https://claude.ai/artifact/H4VzAD1pvjyQs21UuUUtXv — 이 파일과 충돌하면 이 파일이 우선
- 2차 근거: 유저 케이스 https://claude.ai/artifact/9jKUXatPc6bBaUdZABjJQ9 , 경쟁사 비교(프로젝트 문서 `dearday/COMPETITORS.md`)

## 고정 결정 (바꾸려면 사용자 확인 필요)

| 영역 | 결정 | 이유 / 주의 |
| --- | --- | --- |
| 프레임워크 | Next.js **15** (App Router) + TypeScript strict | AWS Amplify Hosting은 Next.js 12~15만 지원. 16으로 올리지 말 것 |
| API | `app/api/**/route.ts` Route Handlers, `export const runtime = 'nodejs'` | Amplify는 Edge runtime · Edge middleware · streaming · on-demand ISR · `unstable_after` 미지원 → 쓰지 말 것 |
| DB | Postgres + Drizzle ORM. 운영은 Neon(싱가포르 리전) | 서울 리전 없음 → 왕복 지연 큼. 페이지당 쿼리 1~2회로 제한 |
| 파일 | Cloudflare R2 (S3 호환, `@aws-sdk/client-s3` + presigner) | 브라우저가 presigned PUT으로 직접 업로드. 서버는 파일을 나르지 않음 |
| 인증 | 카카오 OAuth(authorization code)를 서버에서 처리 → 서명된 httpOnly 세션 쿠키 | 토큰을 localStorage에 두지 않음 |
| 지도·공유 | 카카오 JS SDK (지도, `Kakao.Share`)는 클라이언트 컴포넌트에서만 로드 |  |
| 스타일 | SCSS Modules + CSS 변수(테마). Tailwind 쓰지 않음 | 기존 레거시 스타일을 그대로 이식 |
| 패키지 | pnpm, Node 20 |  |
| 결제 · 유료 | 한피 결제 허브(payments v2)로만 처리. 유료 범위 · 가격은 프로젝트 문서 `dearday/PRICING.md` | 기능 차이(사진 한도, 하단 문구, 봉투 · 효과)는 `shared/entitlements.ts` 한 곳에서만 읽음. 기능마다 따로 잠그지 말 것. 아래 '한피 결제 허브 연동' 규칙을 따름 |
| 돈 | dearday는 돈을 받거나 보관하지 않음 | 계좌 표시 · 복사 · 송금 앱(토스 · 카카오페이) 연결 · 주최자의 입금 체크까지만. 대신 받아 나눠 주는 기능은 만들지 말 것 |

## 폴더 구조

```
app/
  page.tsx                      랜딩
  dashboard/                    내 초대장 목록 · 응답 집계 (로그인 필요)
  edit/[id]/                    편집기 (로그인 필요)
  i/[slug]/page.tsx             공개 초대장: 서버 렌더링 + generateMetadata(OG)
  terms/, privacy/              이용약관 · 개인정보처리방침
  api/auth/kakao/{login,callback,logout}/route.ts
  api/invitations/...           초대장 · 블록 CRUD (소유자만)
  api/uploads/presign/route.ts  R2 업로드 주소 발급
  api/i/[slug]/{rsvp,guestbook}/route.ts   하객 쓰기 API (로그인 없음)
  i/[slug]/event.ics            캘린더 저장 (2차)
  help/                         도움말 · 문의 (2차)
  admin/stats/                  운영 지표, ADMIN_KAKAO_IDS만 (2차)
components/blocks/              블록 UI. 순수 표시용 — DB · 서버 · next/headers import 금지
                                (나중에 앱인토스 미니앱으로 그대로 옮기기 위함)
components/editor/              편집기 UI
lib/db/{schema.ts,client.ts}    드라이버 선택은 client.ts 한 곳에만
lib/auth/, lib/r2.ts
shared/blocks.ts                블록 타입 + zod 스키마 (웹 · API 공용)
```

## 데이터 모델

- `users` id, kakao_id(unique), nickname, created_at
- `invitations` id, owner_id, slug(unique, 8자 랜덤), event_type(wedding|dol|meetup|etc), title, event_at, theme, cover_media_id, status(draft|published), created_at, updated_at
- `blocks` id, invitation_id, type, position, config(jsonb), visible
- `media` id, owner_id, invitation_id, storage_key, width, height, size_bytes
- `rsvps` id, invitation_id, name, attending(bool), party_size, meal(bool|null), answers(jsonb), created_at
- `guestbook_entries` id, invitation_id, name, message, password_hash, hidden, created_at

2차에서 추가 (자세한 건 `docs/PLAN.md`):
- `invitations` + `share`(jsonb: 카톡 카드 제목 · 설명 · 사진), `created_from`(원본 slug, '나도 만들기' 지표)
- `rsvps` + `edit_token_hash`(하객이 자기 응답 수정), `paid`(회비 입금 체크, 주최자만)
- `poll_votes`(투표), `invitation_editors`(공동 편집), `invitation_views_daily`(일별 열람 수)
- `users.kakao_id` nullable + `anonymous`(로그인 없이 시작)
- event_type 추가: `yearend`, `prewedding`, `birthday`, `housewarming`, (P2) `thanks`

런칭 블록 6종: `cover`, `greeting`, `gallery`, `location`, `rsvp`, `guestbook`.
2차 블록: `account`(계좌), `calendar`(캘린더 · D-day), `notice`(안내), `contact`(연락하기), `vote`(투표), (P2) `video`, `music`, `album`.
블록 config는 `shared/blocks.ts`의 zod 스키마로 저장 전에 반드시 검증.

## 코드 규칙

- 공개 초대장 `/i/[slug]`는 invitation + blocks를 **쿼리 1회**(join)로 읽음. 발행 직후 수정이 바로 보여야 하므로 동적 렌더링.
- 모든 API 입력은 zod로 검증. 소유자 API는 세션의 user id와 owner_id 일치 확인.
- 하객 쓰기 API(RSVP · 방명록): 길이 제한(이름 20자, 메시지 300자), IP+slug 기준 간단한 rate limit, 방명록 비밀번호는 bcrypt 해시.
- 하객에게 전화번호 · 주소 등 연락처를 받지 않음 (이름 · 참석 여부 · 인원 · 식사 여부 · 주최자가 만든 질문의 답만).
  주최자가 만드는 질문에도 전화번호 · 주소를 묻는 예시 문구를 넣지 말 것.
- 연락하기 · 계좌 블록은 주최자가 직접 넣은 정보만 보여 줌. 편집기에 "링크를 받은 누구나 볼 수 있어요" 안내.
- 참석자 명단 공개는 모임형 행사 기본 켜짐, 결혼 · 돌 기본 꺼짐. 켜져 있으면 응답 폼에 이름이 공개된다고 안내.
- 하객이 자기 응답 · 투표를 고치는 건 브라우저 localStorage의 토큰으로만. DB에는 토큰 해시만 저장.
- '나도 만들기'와 복제로 새 초대장을 만들 때 다른 사람의 글 · 사진 · 계좌 · 연락처를 절대 가져오지 않음 (본인 초대장 복제만 예외).
- 공개 초대장 성능 예산: 서버 쿼리 1회, `/i/[slug]` First Load JS 140kB 이하. 새 블록 데이터(명단 · 투표 결과 · 방명록)와 무거운 SDK는 화면 근처에서 불러오기.
- 사진은 브라우저에서 긴 변 1600px · webp(q≈0.8)로 줄인 뒤 업로드. 한도는 `shared/entitlements.ts`(지금 10장/초대장).
- DB 마이그레이션은 추가만(테이블 · 컬럼 · enum 값). 삭제 · 이름 변경은 사용자 승인 후.
- UI 문구는 한국어. 모바일 우선(375px 기준), 데스크톱은 가운데 480px 컬럼.
- 비밀값은 환경변수로만. `.env.example`은 최신 유지, `.env*`는 절대 커밋 금지.
- 영상 · 사진 · 폰트 원본 등 큰 바이너리를 레포에 커밋하지 않음 (폰트는 woff2만, 샘플 사진은 R2).

## 환경변수

```
NEXT_PUBLIC_SITE_URL=
DATABASE_URL=
SESSION_SECRET=
KAKAO_REST_API_KEY=
KAKAO_CLIENT_SECRET=          # 필수. 새 카카오 앱은 클라이언트 시크릿이 기본 사용 상태
KAKAO_REDIRECT_URI=
NEXT_PUBLIC_KAKAO_JS_KEY=
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET=dearday-media
R2_PUBLIC_BASE_URL=
DEV_LOGIN=                    # 로컬 전용. 1이면 카카오 없이 개발용 로그인 허용. 운영에서 비워둘 것
ADMIN_KAKAO_IDS=              # (2차) /admin/stats를 볼 수 있는 카카오 회원번호, 쉼표로 구분
PAYMENTS_LIVE=                # 결제 화면 스위치(비우면 닫힘). 플랜 판단 기준이 아님 — 기준 시각은 shared/pricing.ts의 PAYMENTS_LIVE_AT 상수
HANPY_API_ORIGIN=             # https://api.han-py.com (서버 전용)
HANPY_SERVICE_TOKEN=          # 허브 서비스 토큰 (서버 전용, 값은 Amplify에만)
HANPY_NOTIFY_SECRET=          # 허브 결제 알림 서명 키 (서버 전용, 값은 Amplify에만)
MANITO_ENABLED=               # 크리스마스 마니또. 비우면 켜짐, 0이면 마니또 전체 꺼짐(긴급 차단용)
```

Amplify 주의: 콘솔에 넣은 환경변수는 기본적으로 빌드 시점에만 보임. SSR 런타임(Route Handler)에서 쓰려면
`amplify.yml` 빌드 단계에서 필요한 값을 `.env.production`에 써 넣어야 함 (적용 완료). 환경변수를 바꾸면 반드시 재배포.

운영 환경 (2026-11-01 구성 완료): 사이트 `https://thedearday.com` (www → 루트 301), 사진 `https://media.thedearday.com` (R2, 프록시 켜짐),
Amplify 서울 리전, Neon 싱가포르, 카카오 앱 등록 완료. 배포 상태 확인은 `/api/health`.

## 한피 결제 허브 연동 (payments v2)

- 결제는 한피 결제 허브(https://api.han-py.com)가 처리한다. 가이드: hanpy-kr/hanpy-api 의 docs/payments-integration.md (0장 공통 규칙)
- 이 서비스의 키: `invitation`. 허브 호출은 서버 코드에서 `lib/hanpy-payments.ts`(허브 레포 clients/ 에서 그대로 복사, 수정 금지)로만 한다.
- `HANPY_SERVICE_TOKEN`, `HANPY_NOTIFY_SECRET` 은 서버 전용 환경변수다. 브라우저 코드·NEXT_PUBLIC_ 에 넣지 않는다.
- 결제 공급자(그로블·토스 등)를 직접 호출하거나 웹훅을 받지 않는다. 결제 기록 테이블을 새로 만들지 않는다.
- 가격은 허브가 정한다. SKU 는 서버가 고르고, 화면 가격은 listProducts 에서 읽는다. 그로블 결제 링크를 화면에 넣지 않는다 (checkout 의 action.url 로만 이동).
- 유료 기능은 서버에서 허브 이용권(hasEntitlement / hasSubjectEntitlement)으로 연다. 캐시는 알림을 받으면 허브에 다시 조회해 갱신한다. localStorage·쿠키·결제 직후 화면 상태로 판단하지 않는다.
- 결제와 무관한 무료 정책·파생 권한은 코드에 명시 규칙으로 두고, 결제 기록처럼 저장하지 않는다.
- 결제 알림은 verifyHanpyNotification 으로 서명을 확인하고, eventId 로 중복을 거르고, 2xx 로 답한다.
- customerRef·subject.id 는 서비스의 ID 다. 이메일·전화번호·이름을 넣지 않는다.
- 허브에 필요한 API·필드가 없으면 서비스에서 우회하지 말고 멈춘 뒤 "허브 요청"으로 정리해 사람에게 넘긴다.

dearday 규칙 (2026-11-16, `dearday/PRICING.md`):
- SKU: `invitation.premium.family.open`(9,900, 결혼 · 돌 · 감사장, 오픈 특가) · `invitation.premium.family`(14,900, 판매 중지로 시작) · `invitation.premium.meetup`(3,900, 그 밖의 모임). 이용권 키 `premium`, 대상 `{ type: 'invitation', id: 초대장 UUID }`, customerRef = `users.id`
- 결제 없이 프리미엄(명시 규칙): ① `PAYMENTS_LIVE_AT`(shared/pricing.ts 상수, KST 명시, 결제 여는 날 값을 정해 함께 배포. 그 전까지 null = 모두 프리미엄) 전에 만든 초대장. 스위치 `PAYMENTS_LIVE`를 잠깐 꺼도 이 판단은 바뀌지 않음 ② 2027-01-31 23:59:59(KST)까지 만든 모임 초대장(단, 하단 문구 숨기기는 불가) ③ 허브 이용권이 있는 결혼 · 돌 초대장에서 만든 청첩장 모임 · 감사장(`derived_from_id`)
- 가족 초대(event_type `kids`, 2026-11-23, 프로젝트 문서 `dearday/FAMILY-INVITE.md`): 결제 없이 프리미엄(봉투 · 효과 포함, 하단 문구 숨기기 불가) — 명시 규칙, 허브 조회 · 결제 버튼 없음. 처음 발행 + 72시간에 하객 링크 만료(만료 화면, 하객 쓰기 410, 편집 잠금, 주최자 화면은 유지). 날짜는 오늘 · 내일 · 모레(KST)만. 계정당 만료 안 된 가족 초대 동시 1개(서버 409). `family`는 SKU 이름과 겹쳐 쓰지 않는다.
- 크리스마스 파티(event_type `christmas`, 2026-11-27, 프로젝트 문서 `dearday/CHRISTMAS.md`): 모임 묶음(명단 공개 기본 켜짐 · meetup SKU · 모임 무료 이벤트 대상). 크리스마스 표지는 무료(잠그지 않음). /new에는 시즌(~2026-12-25 KST) 상수로만 보이고, 만든 초대장은 계속 동작. 마니또 짝 정보는 서버 HTML · RSC · OG · 공유 카드 · .ics · 명단 API에 절대 싣지 않고 본인 응답 토큰 확인 때만 API로.
- 결혼 봉투 연출(프로젝트 문서 `dearday/ENVELOPES.md`, 2026-11-27): 봉투 A · B · C · D 25종은 모두 프리미엄, 무료는 봉투 없이 2안 금박 빛만. 리본 봉투 영상 자산(약 167KB)은 그 봉투를 고른 초대장에서만 받는 조건으로 예산 예외 허용.
- 환불 판단(2026-11-23): 결제 7일 이내 + 아직 공유(링크 복사 · 카톡 공유 · QR 저장) · 주최자 외 열람 전이면 전액 환불 가능. 표시용 판단이며 실제 환불은 그로블 → 허브 알림으로만.
- 옛 자체 결제 코드(그로블 · 토스 · `orders`)는 전환 확인 뒤 지운다. `orders` 테이블은 법정 보관용으로 남긴다.
- 실결제 확인: 관리자에게만 "허브 이용권 있음/없음(허브 즉시 조회)"과 "프리미엄 근거(허브 결제 / 오픈 전 생성 / 모임 이벤트 / 부모 상속 / 결제 꺼짐 / 무료)"를 따로 보여 준다(허브 검토 2026-11-17).

## 작업 방식

- 순서는 `docs/PLAN.md`(2차)를 따름. 1차 기록은 `docs/archive/PLAN-1차.md`. 작업 단위로 작게 커밋 · 푸시하고, 같은 커밋에서 PLAN.md 체크박스를 갱신.
- 완료 기준: `pnpm lint && pnpm typecheck && pnpm build` 통과 + 해당 화면을 Playwright 모바일 뷰포트(390×844)로 열어 스크린샷 확인.
- 사용자 계정 · 키가 필요해 막히면: 로컬 Postgres · `DEV_LOGIN` · 가짜 업로드 등으로 우회하고 PLAN.md에 ⏸ 표시 후 다음 작업으로.
- 되돌릴 수 없는 작업(강제 푸시, DB 삭제, 운영 배포 설정 변경)은 PLAN.md에 사용자 승인이 기록된 것만 실행.
