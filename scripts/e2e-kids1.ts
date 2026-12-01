/**
 * 가족 초대(kids-1) 확인(로컬). 실행: pnpm e2e:kids1
 * 앱: DEV_LOGIN=1, 로컬 Postgres(DATABASE_URL), NEXT_PUBLIC_SITE_URL=http://localhost:3001 로 빌드한 서버.
 * 시계 이동은 앱에 시계 우회를 넣지 않고 DB의 published_at을 73시간 전으로 바꿔서 한다(개발 DB 전용).
 * 그림 파일은 E2E_DRAWING(기본 /tmp/kids-drawing.jpg) — 테스트용으로 만든 가짜 그림, 레포에 넣지 않는다.
 * 이름은 모두 가상: 아이 '지우 · 민준', 받는 분 '아빠'.
 */
import { execFileSync } from 'node:child_process'

import { chromium, type BrowserContext, type Page } from 'playwright'

const BASE = process.env.E2E_BASE ?? 'http://localhost:3001'
const SHOT = process.env.E2E_SHOT_DIR
const DRAWING = process.env.E2E_DRAWING ?? '/tmp/kids-drawing.jpg'
const DB = 'postgres://dearday:dearday@localhost:5432/dearday'
const sql = (q: string) => execFileSync('psql', [DB, '-tAc', q]).toString().trim()

let failures = 0
function check(ok: unknown, label: string) {
  console.log(`${ok ? '✅' : '❌'} ${label}`)
  if (!ok) failures++
}
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', reducedMotion: 'reduce' as const }
const errors: string[] = []
async function newPage(ctx: BrowserContext): Promise<Page> {
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  await page.route(/t1\.kakaocdn\.net|dapi\.kakao\.com/, (r) => r.abort())
  return page
}
const api = (page: Page, path: string, method: string, body?: unknown) =>
  page.evaluate(
    async ([p, m, b]) => {
      const r = await fetch(p as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? (b as string) : undefined })
      return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> }
    },
    [path, method, body ? JSON.stringify(body) : null],
  )
async function shot(page: Page, name: string) {
  if (SHOT) await page.screenshot({ path: `${SHOT}/${name}.png` })
}
async function saved(page: Page) {
  await page.getByRole('status').filter({ hasText: '저장됨' }).waitFor({ timeout: 20000 })
}
const cfgOf = (id: string, type: string) => JSON.parse(sql(`select config from blocks where invitation_id='${id}' and type='${type}'`))
const docOf = (id: string) => {
  const meta = JSON.parse(
    sql(`select json_build_object('title',title,'eventType',event_type,'eventAt',event_at,'theme',theme,'font',font,'share',share) from invitations where id='${id}'`),
  )
  const blocks = JSON.parse(sql(`select coalesce(json_agg(json_build_object('id',id,'type',type,'visible',visible,'config',config) order by position),'[]') from blocks where invitation_id='${id}'`))
  return { meta, blocks }
}

/** KST 기준 오늘 + n일 날짜 문자열 (YYYY-MM-DD) */
const kstDay = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10)

async function main() {
  // 이전 실행 정리 (개발용 계정 dev-6 · dev-7)
  sql(`delete from invitations where owner_id in (select id from users where kakao_id in ('dev-6','dev-7'))`)

  const browser = await chromium.launch()
  const host = await newPage(await browser.newContext(mobile))
  await host.goto(`${BASE}/api/auth/kakao/login?dev=1&as=6&next=/new`)

  // ───────── 1. /new 위치 ─────────
  const first = host.locator('button[data-type]').first()
  check((await first.getAttribute('data-type')) === 'kids', '/new: 가족 초대가 목록 맨 위')
  check((await host.getByText('아빠 빨리 오세요 · 할머니 놀러 오세요').count()) === 1, '/new: 부제 문구')
  await shot(host, 'kids-new')

  // ───────── 2. 만들기 → 편집기 ─────────
  await first.click()
  await host.waitForURL(/\/edit\//)
  const id = host.url().split('/edit/')[1]
  check(sql(`select event_type from invitations where id='${id}'`) === 'kids', 'event_type kids로 만들어짐')
  const types = sql(`select string_agg(type, ',' order by position) from blocks where invitation_id='${id}'`)
  check(types === 'cover,greeting,rsvp,location,notice,gallery', `기본 블록 구성: ${types}`)
  check(cfgOf(id, 'cover').layout === 'text', '표지: 글자만(손글씨 편지)')
  check(cfgOf(id, 'rsvp').mode === 'quick' && cfgOf(id, 'rsvp').recipient === '아빠', '답장: 빠른 답장 · 받는 분 아빠')
  check(sql(`select visible from blocks where invitation_id='${id}' and type='location'`) === 'f', '장소 블록은 숨김으로 시작')
  await host.getByTestId('kids-notice').waitFor()
  const notice = (await host.getByTestId('kids-notice').textContent()) ?? ''
  check(notice.includes('링크를 받은 누구나 볼 수 있어요') && notice.includes('3일 뒤 닫혀요') && notice.includes('아이 얼굴'), '편집기 안내 문구')
  check((await host.getByLabel('행사 종류').count()) === 0, '행사 종류 바꾸기 칸이 없음(kids 고정)')
  await host.waitForTimeout(500)
  await shot(host, 'kids-editor')

  // ───────── 3. 날짜 제한 (오늘 · 내일 · 모레) ─────────
  const bad = kstDay(3)
  await host.getByLabel('날짜').fill(bad)
  await host.getByLabel('시간').fill('19:00')
  check((await host.getByTestId('kids-date-hint').getAttribute('role')) === 'alert', `UI: 모레의 모레(${bad})는 안내가 경고로 바뀜`)
  await host.getByRole('button', { name: '발행하기' }).first().click()
  check(await host.getByRole('button', { name: '발행하기' }).last().isDisabled(), '발행 전 점검: 날짜가 범위 밖이면 발행 버튼이 막힘')
  check((await host.getByTestId('kids-date-block').count()) === 1, '발행 전 점검: 날짜 안내 문구')
  await host.getByRole('button', { name: '닫기' }).click()
  const badSave = await api(host, `/api/invitations/${id}`, 'PUT', { ...docOf(id), meta: { ...docOf(id).meta, eventAt: `${bad}T19:00:00+09:00` } })
  check(badSave.status === 400, `API: 범위 밖 날짜 저장은 400 (${badSave.status})`)
  const noPub = await api(host, `/api/invitations/${id}/publish`, 'POST', { published: true })
  check(noPub.status === 400, `API: 날짜 없이 발행은 400 (${noPub.status})`)
  const okDay = kstDay(0)
  await host.getByLabel('날짜').fill(okDay)
  await host.getByLabel('시간').fill('19:00')
  await saved(host)
  for (let i = 0; i < 20 && !sql(`select event_at from invitations where id='${id}'`).startsWith(okDay); i++) await host.waitForTimeout(400)
  check(sql(`select (event_at at time zone 'Asia/Seoul')::date::text from invitations where id='${id}'`) === okDay, '오늘 날짜는 저장됨')

  // ───────── 4. 받는 분 · 아이 이름 ─────────
  await host.getByRole('button', { name: '인사말', exact: true }).click()
  check(await host.getByTestId('kids-recipient-엄마').isVisible(), '인사말: 받는 분 버튼(엄마 · 할머니 · 할아버지 · 직접)')
  await host.getByLabel('아이 이름 1').fill('지우')
  await host.getByRole('button', { name: '+ 아이 추가' }).click()
  await host.getByLabel('아이 이름 2').fill('민준')
  await saved(host)
  for (let i = 0; i < 20 && cfgOf(id, 'rsvp').recipient !== '아빠'; i++) await host.waitForTimeout(300)
  const cover = cfgOf(id, 'cover')
  check(cover.title === '아빠, 빨리 오세요!' && cover.subtitle === '지우 · 민준 드림', `표지 제목 · 부제가 따라 바뀜(${cover.title} / ${cover.subtitle})`)
  check(sql(`select title from invitations where id='${id}'`) === '지우 · 민준의 초대장', '초대장 제목이 따라 바뀜')
  await host.getByRole('button', { name: '추천 문구' }).click()
  await host.getByRole('button', { name: '추천 문구 2 고르기' }).click()
  await saved(host)
  for (let i = 0; i < 20 && !String(cfgOf(id, 'greeting').message).includes('같이 먹어요'); i++) await host.waitForTimeout(300)
  const msg = String(cfgOf(id, 'greeting').message)
  check(msg.includes('아빠, 오늘 저녁에 같이 먹어요') && msg.includes('지우 · 민준 드림'), '추천 문구에 받는 분 · 아이 이름이 들어감(이름 뒤 조사 없음)')
  // 받는 분을 엄마로 → 표지 · 답장 · 미션 · 문구가 따라 바뀜
  await host.getByTestId('kids-recipient-엄마').click()
  await saved(host)
  for (let i = 0; i < 20 && cfgOf(id, 'rsvp').recipient !== '엄마'; i++) await host.waitForTimeout(300)
  check(cfgOf(id, 'cover').title === '엄마, 빨리 오세요!' && cfgOf(id, 'notice').title === '엄마 미션', '엄마로 바꾸면 표지 제목 · 미션 제목이 따라 바뀜')
  check(String(cfgOf(id, 'greeting').message).startsWith('엄마, 오늘 저녁에'), '추천 문구도 엄마로 바뀜')
  await host.getByTestId('kids-recipient-아빠').click()
  await saved(host)
  for (let i = 0; i < 20 && cfgOf(id, 'rsvp').recipient !== '아빠'; i++) await host.waitForTimeout(300)

  // 장소: 우리 집 — 글자만 (API로 켜기. 주소 · 좌표를 넣어도 서버가 지움)
  const d1 = docOf(id)
  const withLoc = {
    meta: d1.meta,
    blocks: d1.blocks.map((b: { type: string; visible: boolean; config: Record<string, unknown> }) =>
      b.type === 'location' ? { ...b, visible: true, config: { ...b.config, placeName: '우리 집', time: '', address: '서울시 가상구 예시로 1', lat: 37.5, lng: 127 } } : b,
    ),
  }
  const locSave = await api(host, `/api/invitations/${id}`, 'PUT', withLoc)
  check(locSave.status === 200, `장소 저장 (${locSave.status})`)
  const loc = cfgOf(id, 'location')
  check(loc.placeName === '우리 집' && loc.address === '' && loc.lat === null, '우리 집: 글자만 저장(주소 · 좌표는 서버가 지움)')
  await host.reload({ waitUntil: 'networkidle' })

  // 그림 표지(종이에 그린 그림) — 보정해서 올리기
  await host.getByRole('button', { name: /그림 · 사진/ }).click()
  await host.getByRole('switch', { name: /종이에 그린 그림/ }).check()
  check((await host.getByTestId('kids-drawing-hint').count()) === 1, '그림 표지: 보정 안내')
  await host.locator('input[type=file]').first().setInputFiles(DRAWING)
  for (let i = 0; i < 60 && !cfgOf(id, 'cover').image; i++) await host.waitForTimeout(500)
  const cv = cfgOf(id, 'cover')
  check(Boolean(cv.image) && cv.kidsCover === 'drawing' && cv.layout === 'photo', '그림 표지 저장됨(layout photo · kidsCover drawing)')
  await saved(host)

  // ───────── 5. 발행 ─────────
  await host.getByRole('button', { name: '발행하기' }).first().click()
  await host.getByRole('button', { name: '발행하기' }).last().click()
  await host.getByText('초대장이 발행됐어요').waitFor({ timeout: 20000 })
  const slug = sql(`select slug from invitations where id='${id}'`)
  check(sql(`select published_at is not null from invitations where id='${id}'`) === 't', '발행됨(published_at 기록)')
  check((await host.getByRole('link', { name: /프리미엄 결제/ }).count()) === 0, '결제 버튼 · 가격 문구 없음')
  await host.getByRole('button', { name: '닫기' }).first().click().catch(() => {})
  // 카톡 카드 문구
  const og = async (p: Page) => ({
    title: await p.locator('meta[property="og:title"]').getAttribute('content'),
    desc: await p.locator('meta[property="og:description"]').getAttribute('content'),
  })

  // ───────── 6. 하객: 빠른 답장 ─────────
  const guestCtx = await browser.newContext(mobile)
  const guest = await newPage(guestCtx)
  await guest.goto(`${BASE}/i/${slug}?go=rsvp`, { waitUntil: 'networkidle' })
  const meta = await og(guest)
  check(meta.title === '지우 · 민준의 초대장이 도착했어요', `카톡 카드 제목: ${meta.title}`)
  check(meta.desc === '오늘 저녁 7시 · 우리 집', `카톡 카드 설명: ${meta.desc}`)
  check((await guest.getByTestId('kids-drawing').count()) === 1, '표지: 종이에 그린 그림(multiply 종이)')
  check((await guest.getByText('카카오맵').count()) === 0 && (await guest.getByText('주소 복사').count()) === 0, '우리 집: 지도 · 주소 · 길찾기 없이 글자만')
  check((await guest.getByRole('button', { name: '갈게요!' }).isVisible()) && (await guest.getByRole('button', { name: '조금 늦어요' }).isVisible()) && (await guest.getByRole('button', { name: '오늘은 어려워요' }).isVisible()), '답장 버튼 3개')
  check((await guest.getByLabel('성함').count()) === 0, '이름 칸이 없음')
  await guest.evaluate(() => window.scrollTo(0, 0))
  await guest.waitForTimeout(500)
  await shot(guest, 'kids-cover-b')
  await guest.locator('#rsvp').scrollIntoViewIfNeeded()
  await guest.waitForTimeout(600)
  await shot(guest, 'kids-quick-before')
  await guest.getByRole('button', { name: '조금 늦어요' }).click()
  await guest.getByRole('button', { name: '직접' }).click()
  await guest.getByLabel('도착 예정 시각').fill('8시쯤')
  await guest.getByPlaceholder('먼저 먹고 있어요!').fill('먼저 먹고 있어요!')
  await guest.waitForTimeout(300)
  await shot(guest, 'kids-quick-late')
  await guest.getByRole('button', { name: '보내기', exact: true }).click()
  await guest.getByTestId('quick-done').waitFor()
  const r = JSON.parse(sql(`select json_agg(json_build_object('name',name,'attending',attending,'party',party_size,'meal',meal,'answers',answers)) from rsvps where invitation_id='${id}'`))
  check(r.length === 1 && r[0].name === '아빠' && r[0].attending === true && r[0].party === 1 && r[0].meal === null, '응답: 받는 분 이름(아빠)으로 · 1명 · 식사 없음')
  check(r[0].answers.late === '1' && r[0].answers.eta === '8시쯤' && r[0].answers.note === '먼저 먹고 있어요!', '응답: 늦어요 · 8시쯤 · 한마디')
  check(((await guest.getByTestId('quick-done').textContent()) ?? '').includes('조금 늦어요'), '보낸 뒤 화면: 조금 늦어요')
  // 같은 기기에서 고치기 → 한 건 유지
  await guest.getByRole('button', { name: '답장 고치기' }).click()
  await guest.getByRole('button', { name: '갈게요!' }).click()
  await guest.getByTestId('quick-done').waitFor()
  check(sql(`select count(*) from rsvps where invitation_id='${id}'`) === '1' && sql(`select answers::text from rsvps where invitation_id='${id}'`) === '{}', '고치면 같은 응답이 바뀜(1건 · 갈게요)')
  // 이름을 보내도 서버는 받는 분 이름으로 저장 · 한마디 50자 제한
  const g2 = await api(guest, `/api/i/${slug}/rsvp`, 'POST', { name: '아무개', attending: true, partySize: 3, meal: true, answers: { note: 'x'.repeat(51) } })
  check(g2.status === 400, `한마디 51자는 400 (${g2.status})`)
  const g3 = await api(guest, `/api/i/${slug}/rsvp`, 'POST', { name: '아무개', attending: true, partySize: 3, meal: true, answers: {} })
  check(g3.status === 201 && sql(`select name || ':' || party_size from rsvps where invitation_id='${id}' order by created_at desc limit 1`) === '아빠:1', '이름 · 인원을 보내도 아빠 · 1명으로 저장')
  sql(`delete from rsvps where invitation_id='${id}'`)
  // 마지막 응답: 늦어요 + 1시간 (대시보드 확인용)
  const g4 = await api(guest, `/api/i/${slug}/rsvp`, 'POST', { name: '아빠', attending: true, partySize: 1, meal: null, answers: { late: '1', eta: '1시간 뒤' } })
  check(g4.status === 201, `늦어요 · 1시간 뒤 응답 (${g4.status} ${JSON.stringify(g4.body)})`)

  // ───────── 7. 대시보드 ─────────
  await host.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' })
  const chip = host.getByTestId('kids-chip').first()
  check(((await chip.textContent()) ?? '').trim() === '3일 뒤 닫혀요', `대시보드 칩: ${(await chip.textContent())?.trim()}`)
  await shot(host, 'kids-dashboard-chip')
  await host.goto(`${BASE}/dashboard/${id}`, { waitUntil: 'networkidle' })
  check((await host.getByText('조금 늦어요 · 1시간 뒤').count()) >= 1, '응답 보기: 조금 늦어요 · 1시간 뒤')

  // ───────── 8. 두 번째 가족 초대 → 409 ─────────
  const dup = await api(host, '/api/invitations', 'POST', { eventType: 'kids' })
  check(dup.status === 409 && dup.body.code === 'KIDS_LIMIT' && dup.body.existingId === id, `새로 만들기 409 + 기존 id (${dup.status})`)
  const cp = await api(host, `/api/invitations/${id}/duplicate`, 'POST', { mode: 'copy' })
  check(cp.status === 409, `복제 409 (${cp.status})`)
  const own = await api(host, '/api/invitations', 'POST', { eventType: 'kids', from: slug })
  check(own.status === 409, `나도 만들기 409 (${own.status})`)
  const d2 = docOf(id)
  const toMeetup = await api(host, `/api/invitations/${id}`, 'PUT', { ...d2, meta: { ...d2.meta, eventType: 'meetup' } })
  check(toMeetup.status === 400, `kids → 다른 종류 바꾸기 400 (${toMeetup.status})`)
  // 다른 종류는 kids로 못 바꿈
  const other = await api(host, '/api/invitations', 'POST', { eventType: 'etc' })
  const od = docOf(other.body.id as string)
  const toKids = await api(host, `/api/invitations/${other.body.id}`, 'PUT', { ...od, meta: { ...od.meta, eventType: 'kids' } })
  check(toKids.status === 400, `다른 종류 → kids 바꾸기 400 (${toKids.status})`)
  await api(host, `/api/invitations/${other.body.id}`, 'DELETE')
  await host.goto(`${BASE}/new`, { waitUntil: 'networkidle' })
  await host.locator('button[data-type="kids"]').click()
  await host.getByTestId('kids-limit').waitFor()
  check((await host.getByRole('button', { name: '이어서 만들기' }).count()) === 1 && (await host.getByText('지우고 새로 만들기').count()) === 1, '/new: [이어서 만들기] [지우고 새로 만들기] 안내')
  await shot(host, 'kids-limit')
  // 다른 사람(dev-7)은 영향 없음
  const other2 = await newPage(await browser.newContext(mobile))
  await other2.goto(`${BASE}/api/auth/kakao/login?dev=1&as=7&next=/new`)
  const o2 = await api(other2, '/api/invitations', 'POST', { eventType: 'kids' })
  check(o2.status === 201, `다른 계정은 가족 초대를 만들 수 있음 (${o2.status})`)

  // ───────── 9. 72시간 뒤(시계를 73시간 되돌림) ─────────
  sql(`update invitations set published_at = now() - interval '73 hours' where id='${id}'`)
  const exp = await newPage(await browser.newContext(mobile))
  await exp.goto(`${BASE}/i/${slug}`, { waitUntil: 'networkidle' })
  check((await exp.getByTestId('kids-expired').count()) === 1, '하객: 만료 화면')
  check(((await exp.textContent('body')) ?? '').includes('3일이 지나 닫힌 초대장이에요'), '만료 문구')
  check((await exp.getByRole('link', { name: '우리 가족 초대장 만들기' }).count()) === 1, '[우리 가족 초대장 만들기]')
  const html = await exp.content()
  check(!html.includes('지우') && !html.includes('민준') && !html.includes('아빠'), '만료 화면 HTML에 아이 이름 · 문구 없음')
  check(!html.includes('/inv/') && !html.includes('kids-drawing'), '만료 화면 HTML에 그림 없음')
  const em = await og(exp)
  check(!`${em.title}${em.desc}`.includes('지우') && em.title === '3일이 지나 닫힌 초대장이에요', `만료 OG 제목: ${em.title}`)
  const ogImg = (await exp.locator('meta[property="og:image"]').getAttribute('content')) ?? ''
  check(ogImg.includes('/og/') && !ogImg.includes('/inv/'), `만료 OG 이미지는 기본 이미지 (${ogImg})`)
  await shot(exp, 'kids-expired')
  check((await api(exp, `/api/i/${slug}/rsvp`, 'POST', { name: '아빠', attending: true, partySize: 1, meal: null, answers: {} })).status === 410, '하객 쓰기 API: 답장 410')
  check((await api(exp, `/api/i/${slug}/guestbook`, 'POST', { name: 'a', message: 'b', password: '1234' })).status === 410, '하객 쓰기 API: 방명록 410')
  check((await api(exp, `/api/i/${slug}/rsvp`, 'DELETE', { editToken: 'x' })).status === 410, '하객 쓰기 API: 취소 410')
  check((await exp.request.get(`${BASE}/i/${slug}/event.ics`)).status() === 404, '캘린더 저장도 닫힘')

  // 주최자: 편집 잠금 · 응답 보기는 유지 · 대시보드 '닫힘'
  await host.goto(`${BASE}/edit/${id}`, { waitUntil: 'networkidle' })
  check((await host.getByTestId('kids-expired-notice').count()) === 1, '편집기: 닫힘 안내')
  check((await host.locator('[inert]').count()) >= 1 && (await host.getByRole('button', { name: /발행하기|공유하기/ }).count()) === 0, '편집기: 보기만(잠김) · 발행/공유 버튼 없음')
  const d3 = docOf(id)
  const lockedSave = await api(host, `/api/invitations/${id}`, 'PUT', { ...d3, meta: { ...d3.meta, title: '고치기' } })
  check(lockedSave.status === 403, `API: 닫힌 초대장 저장 403 (${lockedSave.status})`)
  await shot(host, 'kids-editor-locked')
  await host.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' })
  const chip2 = host.locator('[data-testid="kids-chip"]').first()
  check(((await chip2.textContent()) ?? '').trim() === '닫힘', '대시보드 칩: 닫힘')
  await shot(host, 'kids-dashboard-closed')
  await host.goto(`${BASE}/dashboard/${id}`, { waitUntil: 'networkidle' })
  check((await host.getByText('조금 늦어요 · 1시간 뒤').count()) >= 1, '닫힌 뒤에도 응답 보기 그대로')

  // 닫힌 뒤에는 새로 만들 수 있음
  const again = await api(host, '/api/invitations', 'POST', { eventType: 'kids' })
  check(again.status === 201, `닫힌 뒤 새 가족 초대 만들기 (${again.status})`)
  // 새 초안이 있으면 또 409
  const again2 = await api(host, '/api/invitations', 'POST', { eventType: 'kids' })
  check(again2.status === 409, `초안도 1개로 셈 (${again2.status})`)

  // ───────── 10. 플랜: 결제 없이 프리미엄, 하단 문구 숨기기 불가 ─────────
  const planGuest = await newPage(await browser.newContext(mobile))
  const slug2 = sql(`select slug from invitations where id='${again.body.id}'`)
  check(slug2.length === 8, '새 초대장 slug')
  sql(`update invitations set status='published', published_at=now(), event_at=now(), share = share || '{"hideMadeWith": true}'::jsonb where id='${again.body.id}'`)
  sql(`update blocks set config = config || '{"subtitle":"지우 · 민준 드림"}'::jsonb where invitation_id='${again.body.id}' and type='cover'`)
  sql(`update blocks set config = config || '{"children":["지우","민준"],"message":"아빠, 빨리 오세요!\\n저녁 준비해 놨어요.\\n\\n지우 · 민준 드림"}'::jsonb where invitation_id='${again.body.id}' and type='greeting'`)
  await planGuest.goto(`${BASE}/i/${slug2}`, { waitUntil: 'networkidle' })
  await planGuest.waitForTimeout(500)
  await shot(planGuest, 'kids-cover-a')
  check((await planGuest.getByText(/dearday/).count()) >= 1, '하단 dearday 문구는 숨겨지지 않음(숨기기 불가)')

  check(errors.length === 0, `페이지 오류 없음 ${errors.join(' | ')}`)
  await browser.close()
  console.log(failures === 0 ? '\nOK' : `\n실패 ${failures}건`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
