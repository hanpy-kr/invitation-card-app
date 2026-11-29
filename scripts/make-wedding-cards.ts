/** 결혼 표지 1 · 2 · 3안을 줄여 찍어 봉투(리본 카드 · 책 표지) 안 그림으로 쓸 정적 이미지를 만든다 (가상의 이름만). 실행 뒤 /tmp/{a,b,c}-card-raw.png → webp 560px */
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const BASE = process.env.E2E_BASE ?? 'http://localhost:3001'
const DB = 'postgres://dearday:dearday@localhost:5432/dearday'
const sql = (q: string) => execFileSync('psql', [DB, '-tAc', q]).toString().trim()

async function main() {
  const browser = await chromium.launch()
  const owner = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' })
  const page = await owner.newPage()
  await page.goto(`${BASE}/api/auth/kakao/login?dev=1&as=14&next=/dashboard`)
  await page.waitForURL(/\/dashboard/)
  for (const key of ['a', 'b', 'c']) {
    const { id } = (await (await owner.request.post(`${BASE}/api/invitations`, { data: { eventType: 'wedding', coverTemplate: key } })).json()) as { id: string }
    sql(`update invitations set event_at='2027-12-26T17:30:00+09:00' where id='${id}'`)
    sql(`update blocks set config = config || '{"groomEn":"HANUL","brideEn":"BORAM","effect":"none","intro":"none"}'::jsonb where invitation_id='${id}' and type='cover'`)
    const { slug } = (await (await owner.request.post(`${BASE}/api/invitations/${id}/publish`, { data: { published: true } })).json()) as { slug: string }
    const g = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' })
    const p = await g.newPage()
    await p.goto(`${BASE}/i/${slug}`)
    await p.waitForTimeout(1800)
    await p.screenshot({ path: `/tmp/${key}-card-full.png` })
    await p.screenshot({ path: `/tmp/${key}-card-raw.png`, clip: { x: 0, y: 200, width: 390, height: 487.5 } })
    await g.close()
    sql(`delete from invitations where id='${id}'`)
  }
  await browser.close()
}
main()
