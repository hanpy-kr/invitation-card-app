/**
 * 대시보드 여러 개 삭제 · 관리자 정보 토글 확인(로컬). 실행: pnpm e2e:p16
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
  await page.goto(`${BASE}/api/auth/kakao/login?dev=1&as=2&next=/dashboard`)
  const mk = async (title: string) => {
    const id = (await api(page, '/api/invitations', 'POST', { eventType: 'wedding', coverTemplate: 'b' })).body.id as string
    sql(`update invitations set title='${title}' where id='${id}'`)
    return id
  }
  sql(`delete from invitations where title like 'E2E 삭제%'`)
  const A = await mk('E2E 삭제 A결제')
  const B = await mk('E2E 삭제 B')
  const C = await mk('E2E 삭제 C')
  const D = await mk('E2E 삭제 D')
  sql(`update invitations set premium_hub=true where id='${A}'`)
  const exists = (id: string) => sql(`select count(*) from invitations where id='${id}'`) === '1'

  await page.goto(`${BASE}/dashboard`)
  await page.getByTestId('select-mode').click()
  check((await page.getByTestId('select-bar').getByText('0개 선택').count()) === 1, '선택 모드: 하단 바 "0개 선택"')
  for (const t of ['E2E 삭제 A결제', 'E2E 삭제 B', 'E2E 삭제 C']) await page.getByRole('button', { name: `${t} 선택` }).click()
  const bar = page.getByTestId('select-bar')
  check((await bar.innerText()).includes('3개 선택'), '3개 선택 → "3개 선택"')
  await shot(page, 'dashboard-select')
  await bar.getByRole('button', { name: '삭제' }).click()
  const dlg = page.getByRole('alertdialog')
  const dt = await dlg.innerText()
  check(dt.includes('3개 초대장을 지울까요?') && dt.includes('응답 · 방명록도 함께 지워지고, 지우면 되돌릴 수 없어요'), '확인 창: "3개 초대장을 지울까요? 응답 · 방명록도 함께 지워져요"')
  check(dt.includes('결제한 초대장 1개가 있어요. 지우면 프리미엄도 함께 사라지고 되돌릴 수 없어요. 환불은 그로블에서 따로 신청해야 해요'), '확인 창: 결제한 초대장 안내 한 줄')
  await shot(page, 'dashboard-delete-confirm')
  await dlg.getByRole('button', { name: '취소' }).click()
  check([A, B, C, D].every(exists), '취소하면 아무것도 안 지워짐')

  // 일부 실패: B를 몰래 지워 두면 404 → 실패로 남음
  sql(`delete from invitations where id='${B}'`)
  await bar.getByRole('button', { name: '삭제' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).click()
  await page.getByTestId('select-notice').waitFor({ timeout: 15000 })
  const nt = await page.getByTestId('select-notice').innerText()
  check(!exists(A) && !exists(C) && exists(D), '성공한 것만 지워지고 나머지는 그대로')
  check(nt.includes('2개를 지웠고') && nt.includes('1개는 지우지 못해'), `일부 실패 안내: ${nt}`)

  // 결제 안 한 것만 고르면 결제 안내 줄 없음
  await page.getByTestId('select-mode').click() // 끝내기
  await page.getByTestId('select-mode').click() // 다시 시작
  await page.getByRole('button', { name: 'E2E 삭제 D 선택' }).click()
  await page.getByTestId('select-bar').getByRole('button', { name: '삭제' }).click()
  const d2 = await page.getByRole('alertdialog').innerText()
  check(d2.includes('1개 초대장을 지울까요?') && !d2.includes('결제한 초대장'), '결제 없는 선택: 결제 안내 줄 없음')
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).click()
  for (let i = 0; i < 20 && exists(D); i++) await page.waitForTimeout(500)
  check(!exists(D), '삭제됨')

  // 일반 사용자: 관리자 정보 없음
  const E = await mk('E2E 삭제 E')
  await page.goto(`${BASE}/edit/${E}`)
  await page.getByLabel('신랑 영문 이름').waitFor()
  check((await page.getByRole('button', { name: /관리자 정보/ }).count()) === 0, '일반 사용자 편집기: [관리자 정보] 없음')
  check((await api(page, `/api/invitations/${E}/admin-info`, 'GET')).status === 404, '일반 사용자: admin-info API 404')
  sql(`delete from invitations where id='${E}'`)

  // 관리자
  const g = await browser.newContext(mobile)
  const ap = await newPage(g)
  await ap.goto(`${BASE}/api/auth/kakao/login?dev=1&as=1&next=/dashboard`)
  const F = (await api(ap, '/api/invitations', 'POST', { eventType: 'wedding', coverTemplate: 'b' })).body.id as string
  await ap.goto(`${BASE}/dashboard`)
  await ap.getByTestId('plan-badge').first().waitFor({ state: 'attached' }).catch(() => undefined)
  check((await ap.locator('[data-testid=admin-hub]').count()) === 0 && !(await ap.content()).includes('허브 이용권'), '관리자 대시보드 카드: 관리자 줄 없음')
  await ap.goto(`${BASE}/edit/${F}`)
  const tog = ap.getByRole('button', { name: /관리자 정보/ })
  await tog.waitFor()
  check((await ap.locator('[data-testid=admin-hub]').count()) === 0, '관리자 편집기: 처음엔 접혀 있음')
  await tog.scrollIntoViewIfNeeded()
  await tog.click()
  const box = ap.locator('[data-testid=admin-hub]')
  await box.waitFor()
  await ap.getByText(/^결제:/).waitFor({ timeout: 15000 })
  const lines = (await box.innerText()).split('\n').filter(Boolean)
  check(lines.length === 3 && lines[0].startsWith('결제:') && lines[1].startsWith('프리미엄인 이유:') && lines[2].startsWith('환불:'), `관리자 정보 3줄: ${lines.join(' / ')}`)
  check(!/허브 이용권|확인 시각/.test(lines.join(' ')), '내부 용어(허브 이용권 · 확인 시각) 없음')
  await box.scrollIntoViewIfNeeded()
  await shot(ap, 'editor-admin-info')
  sql(`delete from invitations where id='${F}'`)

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
