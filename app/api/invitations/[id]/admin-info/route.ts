import type { NextRequest } from 'next/server'

import { adminInvitationInfo } from '@/lib/admin-hub'
import { ApiError, handle, json, requireApiSession } from '@/lib/api'
import { isUuid } from '@/lib/editor'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** 편집기 [관리자 정보]를 펼칠 때만: 결제 · 프리미엄인 이유 · 환불 3줄 (관리자 + 소유자만, 아니면 404) */
export const GET = handle(async (req: NextRequest, { params }: Ctx) => {
  const session = await requireApiSession(req)
  const { id } = await params
  const info = isUuid(id) ? await adminInvitationInfo(session.userId, id) : null
  if (!info) throw new ApiError(404, '찾을 수 없어요.')
  return json(info)
})
