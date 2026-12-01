import 'server-only'

import { and, eq, isNull, or, sql } from 'drizzle-orm'

import { KIDS_EXPIRED_COPY, KIDS_HOURS, isKidsDateOk, isKidsExpired, KIDS_DATE_ERROR } from '@/shared/kids'

import { ApiError } from './api'
import { getDb, schema } from './db/client'

/** 만료 안 된 가족 초대 조건: 아직 발행 전(초안)이거나 처음 발행한 지 72시간이 안 됨 */
function liveKidsWhere(userId: string) {
  return and(
    eq(schema.invitations.ownerId, userId),
    eq(schema.invitations.eventType, 'kids'),
    or(
      isNull(schema.invitations.publishedAt),
      sql`${schema.invitations.publishedAt} > now() - make_interval(hours => ${KIDS_HOURS})`,
    ),
  )
}

/** 이 계정의 만료 안 된 가족 초대(초안 포함) 하나. 없으면 null */
export async function liveKidsOf(userId: string): Promise<{ id: string; status: 'draft' | 'published' } | null> {
  const [row] = await getDb()
    .select({ id: schema.invitations.id, status: schema.invitations.status })
    .from(schema.invitations)
    .where(liveKidsWhere(userId))
    .orderBy(schema.invitations.createdAt)
    .limit(1)
  return row ?? null
}

/** 가족 초대를 새로 만들 수 있는지(만들기 · 복제 · 나도 만들기 · 종류 바꾸기 공통). 못 만들면 409 + 기존 초대장 id */
export async function assertKidsSlot(userId: string, exceptId?: string): Promise<void> {
  const [u] = await getDb()
    .select({ anonymous: schema.users.anonymous })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
  if (u?.anonymous) throw new ApiError(403, '가족 초대는 카카오로 로그인한 뒤 만들 수 있어요.')
  const live = await liveKidsOf(userId)
  if (live && live.id !== exceptId)
    throw new ApiError(409, '이미 만든 가족 초대가 있어요. 가족 초대는 동시에 1개만 만들 수 있어요.', {
      code: 'KIDS_LIMIT',
      existingId: live.id,
    })
}

export { isKidsDateOk, KIDS_DATE_ERROR }

/** 하객 쓰기 · 읽기 API: 닫힌 가족 초대는 410. (invitation 행에 eventType · publishedAt을 같이 읽어 쿼리를 늘리지 않는다) */
export function assertKidsOpen(row: { eventType: string; publishedAt: Date | null }): void {
  if (row.eventType === 'kids' && isKidsExpired(row.publishedAt))
    throw new ApiError(410, KIDS_EXPIRED_COPY)
}
