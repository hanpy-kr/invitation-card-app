import 'server-only'

import { type PlanBasis, planDecision } from '@/shared/entitlements'
import { isFamilyEvent } from '@/shared/pricing'

import { HanpyApiError } from './hanpy-payments'
import { hanpy } from './hanpy'
import { and, eq } from 'drizzle-orm'

import { getDb, schema } from './db/client'
import { derivedPremiumSql, hubConfigured, paymentsLiveAt } from './plan'
import { limitedReason, refundDeadline, refundStatus } from './refund'
import { isAdmin } from './stats'

/** 허브 호출 실패의 종류만(토큰 · 응답 본문은 담지 않음): HanpyApiError는 status · code, 그 밖은 오류 이름 + 메시지 앞부분 */
export type HubFail = { kind: 'api'; status: number; code: string } | { kind: 'other'; name: string; message: string }

function failOf(e: unknown): HubFail {
  if (e instanceof HanpyApiError) return { kind: 'api', status: e.status, code: e.code }
  if (e instanceof Error) return { kind: 'other', name: e.name, message: e.message.replace(/\s+/g, ' ').slice(0, 80) }
  return { kind: 'other', name: 'Error', message: String(e).slice(0, 80) }
}

/** 화면 표시용 한 줄 (관리자 줄 괄호 안) */
export function failShort(f: HubFail): string {
  return f.kind === 'api' ? `${f.status} ${f.code}` : `${f.name}: ${f.message}`
}
/** /admin/stats 칸 표시용 */
export function failLong(f: HubFail): string {
  return f.kind === 'api' ? `status ${f.status} · code ${f.code}` : `${f.name}: ${f.message}`
}

/** /admin/stats '결제 허브' 칸: 설정 여부(값은 절대 안 줌) + listProducts 결과(실패는 status · code만) */
export async function hubAdminPanel() {
  const env = {
    HANPY_API_ORIGIN: Boolean(process.env.HANPY_API_ORIGIN?.trim()),
    HANPY_SERVICE_TOKEN: Boolean(process.env.HANPY_SERVICE_TOKEN?.trim()),
    HANPY_NOTIFY_SECRET: Boolean(process.env.HANPY_NOTIFY_SECRET?.trim()),
  }
  if (!hubConfigured()) return { env, products: null as null, error: null as HubFail | null }
  try {
    const items = (await hanpy.listProducts()).map((p) => ({
      sku: p.sku,
      amount: p.amount,
      onSale: p.onSale,
    }))
    return { env, products: items, error: null as HubFail | null }
  } catch (e) {
    return { env, products: null as null, error: failOf(e) }
  }
}

const BASIS_REASON: Record<PlanBasis, string> = {
  'payments-off': '결제 아직 안 열림(모두 프리미엄)',
  hub: '직접 결제',
  parent: '원래 초대장에서 이어받음',
  'old-order': '옛 결제',
  'before-live': '결제 오픈 전에 만듦',
  'meetup-event': '모임 무료 이벤트',
  'kids-free': '가족 초대(무료)',
  free: '결제 전(무료)',
}

const ORDER_LABEL: Record<string, string> = {
  pending: '결제 대기',
  paid: '결제 완료',
  cancel_requested: '환불 요청',
  canceled: '취소',
  expired: '만료',
}

const md = (d: Date) =>
  new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' }).format(d)

export type AdminInfo = { payment: string; reason: string; refund: string }

/**
 * 편집기 [관리자 정보]를 펼칠 때만 부르는 3줄 (쉬운 말). 허브 이용권 · 주문은 허브에 바로 다시 물어본 값.
 * 관리자 + 그 초대장의 소유자가 아니면 null.
 */
export async function adminInvitationInfo(userId: string, id: string): Promise<AdminInfo | null> {
  if (!(await isAdmin(userId))) return null
  // 관계 쿼리(extras)는 컬럼을 앞 이름 없이 찍어 서브쿼리 안에서 뜻이 바뀐다 → 일반 select로 읽음
  const [row] = await getDb()
    .select({
      id: schema.invitations.id,
      createdAt: schema.invitations.createdAt,
      eventType: schema.invitations.eventType,
      premiumHub: schema.invitations.premiumHub,
      premiumOrderId: schema.invitations.premiumOrderId,
      firstSharedAt: schema.invitations.firstSharedAt,
      firstGuestViewAt: schema.invitations.firstGuestViewAt,
      derivedPremium: derivedPremiumSql(),
    })
    .from(schema.invitations)
    .where(and(eq(schema.invitations.id, id), eq(schema.invitations.ownerId, userId)))
    .limit(1)
  if (!row) return null

  let on: boolean | null = null
  let fail: HubFail | null = null
  let order: { status: string; paidAt: string | null; refundedAmount?: number | null } | null | undefined
  if (!hubConfigured()) fail = { kind: 'api', status: 0, code: 'NOT_CONFIGURED' }
  else {
    try {
      const ents = await hanpy.getSubjectEntitlements('invitation', [id])
      on = ents.some((e) => e.key === 'premium' && e.subject?.id === id)
      const [o] = await hanpy.listOrders({ subject: { type: 'invitation', id }, limit: 1 })
      order = o ?? null
    } catch (e) {
      on = null
      fail = failOf(e)
    }
  }

  const { basis } = planDecision({
    liveAt: paymentsLiveAt(),
    createdAt: row.createdAt,
    premiumHub: on ?? Boolean(row.premiumHub),
    premiumOrderId: row.premiumOrderId,
    derivedPremium: Boolean(row.derivedPremium),
    isMeetup: !isFamilyEvent(row.eventType),
    isKids: row.eventType === 'kids',
  })

  let payment: string
  if (fail) payment = `확인 못 함(${failShort(fail)})`
  else if (!order || !order.status) payment = '없음'
  else if (order.status === 'refunded') payment = '환불됨'
  else if (order.status === 'partially_refunded')
    payment = `결제함(일부 환불 ${(order.refundedAmount ?? 0).toLocaleString('ko-KR')}원)`
  else if (order.status === 'paid') payment = '결제함(결제 완료)'
  else payment = ORDER_LABEL[order.status] ?? order.status

  let refund = '해당 없음'
  if (order && order.status === 'paid') {
    const input = { paidAt: order.paidAt, firstSharedAt: row.firstSharedAt, firstGuestViewAt: row.firstGuestViewAt }
    if (refundStatus(input) === 'full') {
      const deadline = refundDeadline(order.paidAt)
      refund = `가능(${deadline ? md(deadline) : '?'}까지 · 아직 안 보냄)`
    } else {
      const why = limitedReason(input)
      refund = `제한(${why === 'expired' ? '결제 후 7일이 지남' : why === 'shared' ? '이미 공유함' : '하객이 이미 열어 봄'})`
    }
  }
  return { payment, reason: BASIS_REASON[basis], refund }
}
