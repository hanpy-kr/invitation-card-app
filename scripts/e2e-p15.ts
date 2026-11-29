/**
 * 프리미엄 '써 보고 발행할 때 결제' 확인(로컬). 실행: pnpm e2e:p15
 * 앱: PAYMENTS_LIVE(과거) · PAYMENTS_LIVE_AT_DEV=2026-11-01 · HANPY_API_ORIGIN=http://localhost:4021 (이 스크립트가 가짜 허브를 띄움)
 *   → 지금 만든 결혼 초대장은 free. 사진은 E2E_PHOTOS(.local/e2e-photos)
 */
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'

import { chromium, type BrowserContext, type Page } from 'playwright'

const BASE = process.env.E2E_BASE ?? 'http://localhost:3001'
const PHOTOS = process.env.E2E_PHOTOS ?? '.local/e2e-photos'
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
  page.on('pageerror', (e) => errors.push(e.message))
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
const cfgOf = (id: string, type: string) => JSON.parse(sql(`select config from blocks where invitation_id='${id}' and type='${type}'`))
const slugOf = (id: string) => sql(`select slug from invitations where id='${id}'`)
const statusOf = (id: string) => sql(`select status from invitations where id='${id}'`)
async function shot(page: Page, name: string) {
  if (SHOT) await page.screenshot({ path: `${SHOT}/${name}.png` })
}
async function saved(page: Page) {
  await page.getByRole('status').filter({ hasText: '저장됨' }).waitFor({ timeout: 20000 })
}

// 가짜 허브: 가격만
const hub = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(
    JSON.stringify({
      items: [
        { sku: 'invitation.premium.family.open', name: 'x', amount: 9900, currency: 'KRW', onSale: true, grants: { key: 'premium', days: null, subjectType: 'invitation' } },
        { sku: 'invitation.premium.meetup', name: 'y', amount: 3900, currency: 'KRW', onSale: true, grants: { key: 'premium', days: null, subjectType: 'invitation' } },
      ],
    }),
  )
})

async function main() {
  await new Promise<void>((r) => hub.listen(4021, r))
  const browser = await chromium.launch()
  const ctx = await browser.newContext(mobile)
  const page = await newPage(ctx)
  await page.goto(`${BASE}/api/auth/kakao/login?dev=1&as=15&next=/new`)

  const id = (await api(page, '/api/invitations', 'POST', { eventType: 'wedding', coverTemplate: 'a' })).body.id as string
  sql(`update blocks set config = config || '{"groomEn":"HANUL","brideEn":"BORAM"}'::jsonb where invitation_id='${id}' and type='cover'`)
  sql(`update invitations set event_at='2027-12-26T17:30:00+09:00' where id='${id}'`)
  await page.goto(`${BASE}/edit/${id}`)
  await page.getByLabel('신랑 영문 이름').waitFor()
  check(cfgOf(id, 'cover').intro === 'none' && cfgOf(id, 'cover').effect === 'none', '새 결혼 초대장(1안): 봉투 · 효과는 꺼진 채 시작')

  // ───────── 1. 결혼 템플릿 표지에도 봉투 · 효과 설정 칸 ─────────
  check((await page.getByTestId('fx-premium-hint').count()) === 1, '1안 표지: 봉투 · 효과 칸에 "프리미엄 기능" 안내')
  const fxGroup = page.getByRole('group', { name: '여는 방식' })
  check(await fxGroup.isVisible(), '1안 표지: "여는 방식" 칸이 보임')
  await fxGroup.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, -140))
  await shot(page, 'editor-template-cover-fx')
  await fxGroup.getByRole('button', { name: '도장 봉투' }).click()
  await page.getByLabel('떨어지는 효과').selectOption('petal')
  await saved(page)
  for (let i = 0; i < 20 && cfgOf(id, 'cover').intro !== 'seal'; i++) await page.waitForTimeout(500)
  check(cfgOf(id, 'cover').intro === 'seal' && cfgOf(id, 'cover').effect === 'petal', '봉투 · 효과 설정이 저장됨')
  // 2안으로 바꿔도 칸이 그대로 보임
  await page.getByRole('button', { name: /^2안 표지/ }).click()
  check(await page.getByRole('group', { name: '여는 방식' }).isVisible(), '2안 표지에도 "여는 방식" 칸')
  await page.getByRole('button', { name: /^1안 표지/ }).click()

  // ───────── 2. 사진 60장까지 올려 보기 ─────────
  await page.getByRole('button', { name: '갤러리', exact: true }).click()
  const files = Array.from({ length: 12 }, (_, i) => `${PHOTOS}/photo_${(i % 4) + 1}.jpg`)
  await page.locator('input[type=file]').last().setInputFiles(files)
  await page.getByText(/12장 · 초대장 전체 12\/60장/).waitFor({ timeout: 90000 })
  check(true, '무료여도 사진 12장을 올릴 수 있음 (편집기 한도 60장)')
  check((await page.getByTestId('photo-premium-note').count()) === 1, '10장 넘으면 사진 칸에 "프리미엄 기능" 안내')
  check((await page.locator('[class*=premiumBadge]').count()) === 2, '11 · 12번째 사진에 프리미엄 표시')
  await saved(page)

  // ───────── 3. 하단 문구 숨기기 토글 (무료여도) ─────────
  const toggle = page.getByTestId('made-with-toggle').locator('input')
  check(!(await toggle.isDisabled()), '하단 문구 숨기기: 무료여도 켤 수 있음')
  await toggle.check()
  await saved(page)

  // ───────── 미리보기: SAMPLE + 안내 ─────────
  await page.getByRole('tab', { name: '미리보기' }).click()
  const banner = page.getByTestId('preview-premium')
  await banner.waitFor()
  const bt = await banner.innerText()
  check(['1안 표지', '봉투 열기', '떨어지는 효과', '사진 12장', '하단 문구 숨기기'].every((w) => bt.includes(w)), `미리보기 안내에 켜 둔 프리미엄 기능 5개 (${bt.replace(/\n/g, ' | ')})`)
  check((await page.locator('[class*=sampleMark]').count()) >= 1, '미리보기: SAMPLE 표시')
  check((await page.locator('[aria-label="미리보기"] [data-cover-template="a"]').count()) === 1, '미리보기: 1안 표지를 그대로 보여 줌')
  check((await page.locator('[aria-label="미리보기"] [data-intro]').count()) === 1, '미리보기: 봉투가 보임')
  check((await page.getByTestId('preview-made-with').count()) === 0, '미리보기: 하단 문구 숨기기 반영')
  await shot(page, 'editor-preview-premium')

  // ───────── 발행 전 점검: 두 길 ─────────
  await page.getByRole('tab', { name: '편집' }).click()
  await page.getByRole('button', { name: '발행하기' }).first().click()
  const dlg = page.getByRole('dialog')
  const check1 = dlg.getByTestId('premium-check')
  await check1.waitFor()
  const items = await check1.locator('li').allInnerTexts()
  check(items.length === 5, `발행 전 점검: 켜 둔 프리미엄 기능 5개 (${items.join(' / ')})`)
  check((await dlg.getByRole('link', { name: /프리미엄 결제하기 · 9,900원/ }).count()) === 1, '발행 전 점검: [프리미엄 결제하기 · 9,900원(허브 가격)]')
  check(await dlg.getByRole('button', { name: '프리미엄 기능 끄고 발행' }).isVisible(), '발행 전 점검: [프리미엄 기능 끄고 발행]')
  check((await dlg.getByRole('button', { name: '발행하기', exact: true }).count()) === 0, '발행 전 점검: 그냥 발행 버튼은 없음')
  await check1.getByRole('button', { name: '프리미엄 기능 끄고 발행' }).scrollIntoViewIfNeeded()
  await shot(page, 'publish-check')
  const refused = await api(page, `/api/invitations/${id}/publish`, 'POST', { published: true })
  check(refused.status === 403 && statusOf(id) === 'draft', `서버도 결제 없이 발행 거부 (${refused.status})`)

  // ───────── 끄고 발행 ─────────
  await dlg.getByRole('button', { name: '프리미엄 기능 끄고 발행' }).click()
  await dlg.getByRole('heading', { name: '초대장이 발행됐어요' }).waitFor()
  check(statusOf(id) === 'published', '끄고 발행: 발행됨')
  const cover = cfgOf(id, 'cover')
  const gal = cfgOf(id, 'gallery')
  const hide = JSON.parse(sql(`select share from invitations where id='${id}'`)).hideMadeWith
  check(cover.template === 'a' && cover.intro === 'seal' && cover.effect === 'petal' && gal.images.length === 12 && hide === true, '설정값은 지우지 않고 그대로 저장돼 있음')

  const g = await browser.newContext(mobile)
  const gp = await newPage(g)
  await gp.goto(`${BASE}/i/${slugOf(id)}`, { waitUntil: 'networkidle' })
  check((await gp.locator('[data-cover-template="b"]').count()) === 1 && (await gp.locator('[data-cover-template="a"]').count()) === 0, '하객 화면: 2안 표지로 대체')
  check((await gp.locator('[data-intro]').count()) === 0, '하객 화면: 봉투 없음')
  const photos = async (p: Page) => {
    const more = p.getByRole('button', { name: /더보기/ })
    if (await more.count()) await more.first().click()
    return p.locator('main img[src*="inv/"]').count()
  }
  const free = await photos(gp)
  check(free === 10, `하객 화면: 사진 앞의 10장만 (${free}장)`)
  check((await gp.getByText('DEARDAY', { exact: true }).count()) >= 1, '하객 화면: 하단 문구가 보임')

  // ───────── 이미 발행한 초대장: 안내 한 줄 ─────────
  await page.goto(`${BASE}/edit/${id}`)
  const notice = page.getByTestId('published-premium-notice')
  await notice.waitFor()
  check((await notice.innerText()).includes('하객 화면에는 결제하기 전까지 반영되지 않아요'), '발행한 초대장: 편집기에 "결제 전까지 반영 안 됨" 안내')

  // ───────── 결제(허브 이용권)하면 설정 그대로 켜짐 ─────────
  sql(`update invitations set premium_hub=true, premium_checked_at=now() where id='${id}'`)
  await gp.reload({ waitUntil: 'networkidle' })
  check((await gp.locator('[data-cover-template="a"]').count()) === 1 && (await gp.locator('[data-intro]').count()) === 1, '결제 뒤: 1안 · 봉투가 그대로 켜짐')
  const paidPhotos = await photos(gp)
  check(paidPhotos === free + 2, `결제 뒤: 사진 12장 모두 보임 (${free} → ${paidPhotos})`)
  check((await gp.getByText('DEARDAY', { exact: true }).count()) === 0, '결제 뒤: 하단 문구 숨김 적용')
  await page.goto(`${BASE}/edit/${id}`)
  check((await page.getByTestId('published-premium-notice').count()) === 0, '결제 뒤: 안내가 사라짐')
  sql(`update invitations set premium_hub=false where id='${id}'`)

  // ───────── 프리미엄 기능이 없으면 그대로 발행 ─────────
  const id2 = (await api(page, '/api/invitations', 'POST', { eventType: 'wedding', coverTemplate: 'b' })).body.id as string
  await page.goto(`${BASE}/edit/${id2}`)
  await page.getByLabel('신랑 영문 이름').waitFor()
  await page.getByRole('button', { name: '발행하기' }).first().click()
  const d2 = page.getByRole('dialog')
  await d2.getByRole('heading').first().waitFor()
  await d2.getByRole('button', { name: '발행하기', exact: true }).waitFor()
  check(cfgOf(id2, 'cover').intro === 'none' && cfgOf(id2, 'cover').effect === 'none', '새 결혼 초대장: 봉투 · 효과는 꺼진 채 시작')
  check((await d2.getByTestId('premium-check').count()) === 0, '무료 기능만 쓰면 점검 없이 [발행하기]')

  check(errors.length === 0, `페이지 오류 없음 ${errors.join(' | ')}`)
  await browser.close()
  hub.close()
  console.log(failures ? `\n실패 ${failures}건` : '\n전부 통과')
  process.exit(failures ? 1 : 0)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
