/**
 * premium-polish-1 확인(로컬): 줄바꿈 · 예식 일시 두 줄 · 방명록 ⋯ 메뉴/날짜 · "가+" 스크롤 숨김 ·
 * 편집기 표지 썸네일에 내 정보 · 대시보드 카드 표지. 실행: pnpm e2e:p17 (앱: DEV_LOGIN=1, 3001)
 * 가상 인물만: 김민준 ♥ 이서연 / MINJUN · SEOYEON. 캡처는 E2E_SHOT_DIR
 */
import { execFileSync } from 'node:child_process'

import { chromium, type BrowserContext, type Page } from 'playwright'

const BASE = process.env.E2E_BASE ?? 'http://localhost:3001'
const SHOT = process.env.E2E_SHOT_DIR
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
  page.on('pageerror', (e) => errors.push(`${page.url()} ${e.message.slice(0, 60)}`))
  page.on('dialog', (d) => d.accept())
  await page.route(/t1\.kakaocdn\.net|dapi\.kakao\.com/, (r) => r.abort())
  return page
}
const api = (page: Page, path: string, method: string, body?: unknown) =>
  page.evaluate(
    async ([p, m, b]) => {
      const r = await fetch(p as string, { method: m as string, headers: { 'Content-Type': 'application/json' }, body: b ? (b as string) : undefined })
      return { status: r.status, body: await r.json().catch(() => ({})) }
    },
    [path, method, body ? JSON.stringify(body) : null],
  )
async function shot(page: Page, name: string) {
  if (SHOT) await page.screenshot({ path: `${SHOT}/${name}.png` })
}
async function main() {
  const browser = await chromium.launch()
  const ctx = await browser.newContext(mobile)
  const page = await newPage(ctx)
  await page.goto(`${BASE}/api/auth/kakao/login?dev=1&as=3&next=/dashboard`)

  sql(`delete from invitations where title like '김민준%'`)
  const id = (await api(page, '/api/invitations', 'POST', { eventType: 'wedding', coverTemplate: 'b' })).body.id as string
  const slug = sql(`select slug from invitations where id='${id}'`)
  const cfg = (type: string, json: object) =>
    sql(`update blocks set config = config || '${JSON.stringify(json).replace(/'/g, "''")}'::jsonb where invitation_id='${id}' and type='${type}'`)
  sql(`update invitations set title='김민준 ♥ 이서연', event_at='2027-04-17T12:30:00+09:00', status='published', published_at=now() where id='${id}'`)
  cfg('cover', { groomEn: 'MINJUN', brideEn: 'SEOYEON' })
  cfg('location', { placeName: '더채플 청담', detail: '3층 루체홀', address: '서울 강남구 샘플로 12' })
  const pos = Number(sql(`select max(position) from blocks where invitation_id='${id}'`)) + 1
  const contact = {
    title: '연락하기',
    people: [
      { relation: '신랑', name: '김민준', phone: '010-1234-5678' },
      { relation: '신랑 아버지', name: '김태호', phone: '010-1111-2222' },
      { relation: '신부 어머니', name: '박지연', phone: '010-3333-4444' },
    ],
  }
  sql(`insert into blocks (invitation_id, type, position, config) values ('${id}', 'contact', ${pos}, '${JSON.stringify(contact)}'::jsonb)`)
  const gbBlock = sql(`select count(*) from blocks where invitation_id='${id}' and type='guestbook'`)
  if (gbBlock === '0') sql(`insert into blocks (invitation_id, type, position, config) values ('${id}', 'guestbook', ${pos + 1}, '{"title":"방명록","message":""}'::jsonb)`)
  sql(`insert into guestbook_entries (invitation_id, name, message, password_hash, created_at) values
    ('${id}', '최하늘', '결혼 진심으로 축하드려요! 행복하게 잘 살아요.', 'x', now()),
    ('${id}', '정소미', '작년에 남긴 오래된 축하 글이에요.', 'x', now() - interval '400 days')`)

  const guest = await newPage(await browser.newContext(mobile))
  await guest.goto(`${BASE}/i/${slug}`)

  // ───────── 1. 줄바꿈 ─────────
  const col = await guest.locator('[data-guest-column]').evaluate((el) => {
    const s = getComputedStyle(el)
    return { wb: s.wordBreak, ow: s.overflowWrap }
  })
  check(col.wb === 'keep-all' && col.ow === 'anywhere', `/i 최상위: word-break keep-all · overflow-wrap anywhere (${col.wb} / ${col.ow})`)
  const rel = guest.locator('ul li small', { hasText: '신랑 아버지' }).first()
  await rel.scrollIntoViewIfNeeded()
  const rh = await rel.evaluate((el) => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight) || 20 }))
  check(rh.h < rh.lh * 1.6, `연락하기: '신랑 아버지'가 한 줄 (높이 ${rh.h.toFixed(0)}px)`)
  const motherH = await guest.locator('ul li small', { hasText: '신부 어머니' }).first().evaluate((el) => el.getBoundingClientRect().height)
  check(motherH < rh.lh * 1.6, `연락하기: '신부 어머니'도 한 줄 (${motherH.toFixed(0)}px)`)
  await guest.locator('ul li small', { hasText: '신랑 아버지' }).first().evaluate((el) => el.closest('section')?.scrollIntoView())
  await shot(guest, 'contact')

  // ───────── 2. 예식 일시 두 줄 ─────────
  const when = guest.locator('p', { hasText: /^토요일 오후 12시 30분$/ }).first()
  check((await when.count()) === 1, `예식 일시 1줄: "토요일 오후 12시 30분" (장소 없이)`)
  const venueP = guest.locator('p', { hasText: /^더채플 청담 · 3층 루체홀$/ })
  check((await venueP.count()) >= 1, '예식 일시 2줄: "더채플 청담 · 3층 루체홀"')
  await when.scrollIntoViewIfNeeded()
  await guest.evaluate(() => window.scrollBy(0, -140))
  await shot(guest, 'calendar')
  // 중복 제거: 장소명에 이미 있는 층/홀은 한 번만
  sql(`update blocks set config = config || '{"placeName":"3층 루체홀 웨딩","detail":"3층 루체홀"}'::jsonb where invitation_id='${id}' and type='location'`)
  await guest.reload()
  check((await guest.locator('p', { hasText: /^3층 루체홀 웨딩$/ }).count()) >= 1 && (await guest.locator('p', { hasText: /3층 루체홀 웨딩 · 3층 루체홀/ }).count()) === 0, '장소명에 이미 있는 홀 이름은 한 번만')
  // 장소가 없으면 줄 자체가 없음
  sql(`update blocks set config = config || '{"placeName":"","detail":""}'::jsonb where invitation_id='${id}' and type='location'`)
  await guest.reload()
  check((await guest.locator('[class*="cl-venue"]').count()) === 0, '장소가 없으면 둘째 줄이 없음')
  sql(`update blocks set config = config || '{"placeName":"더채플 청담","detail":"3층 루체홀"}'::jsonb where invitation_id='${id}' and type='location'`)
  await guest.reload()

  // ───────── 3. 방명록 ─────────
  await guest.locator('text=축하 글 남기기').scrollIntoViewIfNeeded()
  await guest.locator('time').first().waitFor({ timeout: 15000 })
  const times = await guest.locator('time').allInnerTexts()
  check(times.some((t) => /^\d{1,2}월 \d{1,2}일$/.test(t)), `방명록 날짜: 올해는 "11월 29일" 꼴 (${times.join(' / ')})`)
  check(times.some((t) => /^\d{4}년 \d{1,2}월 \d{1,2}일$/.test(t)), '방명록 날짜: 올해가 아니면 연도 포함')
  check((await guest.getByRole('button', { name: '지우기', exact: true }).count()) === 0, '방명록: 글마다 보이던 "지우기"가 없음')
  const more = guest.getByRole('button', { name: /님 글 더보기/ })
  check((await more.count()) === 2, '방명록: 글마다 ⋯ 버튼')
  await more.first().click()
  check((await guest.getByRole('menuitem', { name: '지우기' }).count()) === 1, '⋯ 메뉴에는 "지우기" 하나')
  await guest.locator('ul li', { has: guest.locator('time') }).first().scrollIntoViewIfNeeded()
  await guest.evaluate(() => window.scrollBy(0, 120))
  await shot(guest, 'guestbook-menu')
  await guest.getByRole('menuitem', { name: '지우기' }).click()
  check((await guest.getByPlaceholder('남길 때 쓴 비밀번호').count()) === 1, '지우기를 누르면 비밀번호 입력')

  // ───────── 4. 가+ 버튼: 스크롤 중 숨김 · 멈추면 0.8초 뒤 보임 · 표지에서는 보임 ─────────
  const fab = guest.getByRole('button', { name: /큰 글씨로 보기|글씨 원래 크기로/ })
  await guest.evaluate(() => window.scrollTo(0, 0))
  await guest.waitForTimeout(200)
  check((await fab.getAttribute('data-hidden')) === null, '"가+": 표지 화면에서는 보임')
  await guest.evaluate(() => window.scrollTo(0, 2600))
  await guest.waitForTimeout(250)
  check((await fab.getAttribute('data-hidden')) !== null, '"가+": 스크롤 중에는 숨김')
  await shot(guest, 'fab-scrolling')
  await guest.waitForTimeout(1200)
  check((await fab.getAttribute('data-hidden')) === null, '"가+": 멈추고 0.8초 뒤 다시 보임')
  await shot(guest, 'fab-stopped')
  await fab.click()
  check((await fab.getAttribute('aria-pressed')) === 'true', '"가+": 누르면 큰 글씨 켜짐(저장 방식 그대로)')

  // ───────── 5. 편집기 표지 썸네일에 내 정보 ─────────
  const ed = page
  await ed.goto(`${BASE}/edit/${id}`)
  await ed.getByLabel('신랑 영문 이름').waitFor({ timeout: 20000 })
  const thumbs = ed.getByRole('group', { name: '표지 템플릿' })
  const tt = await thumbs.innerText()
  check(tt.includes('MINJUN') && tt.includes('SEOYEON') && !tt.includes('HANUL') && !tt.includes('BORAM'), `썸네일: 내 영문 이름(MINJUN · SEOYEON), 예시 이름 아님 (${tt.replace(/\s+/g, ' ').slice(0, 80)})`)
  check(/APR|April|17/i.test(tt) && !/DEC/i.test(tt), '썸네일: 내 날짜(4월 17일)로 그림')
  // 이름을 비우면 예시로 대체
  await ed.getByLabel('신랑 영문 이름').fill('')
  await ed.waitForFunction(() => document.querySelector('[aria-label="표지 템플릿"]')?.textContent?.includes('HANUL'), null, { timeout: 5000 }).catch(() => {})
  const tt2 = await thumbs.innerText()
  check(tt2.includes('HANUL') && tt2.includes('BORAM'), '이름이 비어 있으면 예시(HANUL · BORAM)로 대체')
  await ed.getByLabel('신랑 영문 이름').fill('MINJUN')
  await ed.getByRole('status').filter({ hasText: '저장됨' }).waitFor({ timeout: 20000 })
  await ed.getByLabel('신랑 영문 이름').scrollIntoViewIfNeeded()
  await ed.evaluate(() => window.scrollBy(0, -260))
  await shot(ed, 'editor-cover-thumbs')

  // ───────── 6. 대시보드 카드에 실제 표지 ─────────
  await ed.goto(`${BASE}/dashboard`)
  const card = ed.locator('article', { hasText: '김민준 ♥ 이서연' }).first()
  await card.waitFor()
  const hero = card.locator('[class*="hero"]').first()
  check((await hero.locator('[data-cover-template="b"]').count()) === 1, '대시보드 카드: 2안 표지 미리보기가 들어감')
  check((await hero.innerText()).includes('MINJUN'), '대시보드 카드: 표지의 이름이 보임')
  await card.scrollIntoViewIfNeeded()
  await shot(ed, 'dashboard-card')

  check(errors.length === 0, `페이지 오류 없음 ${errors.slice(0, 2).join(' | ')}`)
  await browser.close()
  if (failures) {
    console.log(`실패 ${failures}건`)
    process.exit(1)
  }
  console.log('전부 통과')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
