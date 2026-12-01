import { collectMediaRefs } from './media'
import { MEETUP_EVENT_UNTIL } from './pricing'

/**
 * 가격 레버 — 기능 차이는 여기만 바꾼다(가격은 shared/pricing.ts). 기능마다 따로 잠그지 말 것.
 * 웹 · API · 편집기 공용이라 서버 전용 import를 두지 않는다.
 *
 * 플랜
 *  - premium: 결제된 초대장(또는 결제된 결혼 · 돌에서 파생된 청첩장 모임 · 감사장).
 *             PAYMENTS_LIVE가 꺼져 있으면(= 결제 시작 전) 모든 초대장이 premium과 같다.
 *  - legacy : 결제가 시작되기 전에 만든 초대장. 소급하지 않으므로 그때 쓰던 그대로(봉투 · 효과 · 사진 10장).
 *  - free   : 결제 시작 뒤에 만든 무료 초대장.
 */
export interface Entitlements {
  /** 초대장 하나에 올릴 수 있는 사진 수 (표지 + 사진첩 + 공유 카드) */
  photoLimit: number
  /** 하객 화면 맨 아래 'dearday로 만든 초대장' 문구를 주최자가 숨길 수 있음 (기본은 표시) */
  canHideMadeWith: boolean
  /** 표지 봉투 열기 · 떨어지는 효과. false면 설정이 있어도 하객 화면에 나오지 않음 */
  introEffects: boolean
  /** 결혼 표지 템플릿 1안 · 3안을 하객 화면에 보여 줌 (2안은 누구나). false면 2안으로 대체 표시 */
  coverTemplates: boolean
}

/**
 *  - event  : 모임 연말 이벤트(결제 없이 사진 60 · 봉투 · 효과, 하단 문구 숨기기는 불가). shared/pricing.ts MEETUP_EVENT_UNTIL까지.
 *  - legacy : 옛 값. 결제 시작 전에 만든 초대장은 이제 premium과 같게 열려 resolvePlan이 더는 주지 않는다.
 */
export type Plan = 'free' | 'legacy' | 'premium' | 'event' | 'kids'

const FREE: Entitlements = {
  photoLimit: 10,
  canHideMadeWith: false,
  introEffects: false,
  coverTemplates: false,
}
const EVENT: Entitlements = {
  photoLimit: 60,
  canHideMadeWith: false,
  introEffects: true,
  coverTemplates: false,
}
/** 가족 초대: 결제 없이 프리미엄(봉투 · 효과 · 사진 60장). 하단 문구 숨기기는 불가 */
const KIDS: Entitlements = {
  photoLimit: 60,
  canHideMadeWith: false,
  introEffects: true,
  coverTemplates: false,
}
const PREMIUM: Entitlements = {
  photoLimit: 60,
  canHideMadeWith: true,
  introEffects: true,
  coverTemplates: true,
}

/** 결혼 표지 템플릿 중 무료로 쓸 수 있는 안 (나머지는 프리미엄). 잠금 규칙은 이 한 곳 */
export const FREE_COVER_TEMPLATE = 'b' as const
/** 크리스마스 금박 표지는 프리미엄으로 잠그지 않음 (dearday/CHRISTMAS.md 가격 A안) */
export const CHRISTMAS_COVER_TEMPLATE = 'x' as const

/** 이 이용권으로 template 표지를 쓸 수 있나. 못 쓰면 FREE_COVER_TEMPLATE으로 대체해 보여 준다 */
export function coverTemplateLocked(template: string, ent: Pick<Entitlements, 'coverTemplates'>): boolean {
  return template !== FREE_COVER_TEMPLATE && template !== CHRISTMAS_COVER_TEMPLATE && !ent.coverTemplates
}

/** 로그인 없이 만들기 시작한 임시 사용자 (카카오로 로그인하면 원래 플랜) */
const ANONYMOUS_PHOTO_LIMIT = 3

/** 플랜 없이 부르면 무료 기준(랜딩 · 약관의 '사진 N장' 같은 고정 문구용) */
export function getEntitlements(opts?: { plan?: Plan; anonymous?: boolean }): Entitlements {
  const base =
    opts?.plan === 'premium' || opts?.plan === 'legacy'
      ? PREMIUM
      : opts?.plan === 'event'
        ? EVENT
        : opts?.plan === 'kids'
          ? KIDS
          : FREE
  return opts?.anonymous ? { ...base, photoLimit: ANONYMOUS_PHOTO_LIMIT } : base
}

export const PLAN_FEATURES = { free: FREE, premium: PREMIUM } as const

export type PlanBasis =
  | 'kids-free'
  | 'payments-off'
  | 'hub'
  | 'parent'
  | 'old-order'
  | 'before-live'
  | 'meetup-event'
  | 'free'

/**
 * 초대장의 플랜과 그 근거 (순수 함수).
 * liveAt: shared/pricing.ts의 PAYMENTS_LIVE_AT(고정 시각). null이거나 아직 안 됐으면 결제 시작 전.
 */
export function planDecision(input: {
  liveAt: Date | null
  now?: Date
  createdAt: Date | string
  /** 허브 이용권 캐시 (invitations.premium_hub) */
  premiumHub: boolean
  /** 옛 자체 결제로 받은 프리미엄 (전환기 안전장치. 운영 paid 0건이면 정리 때 지움) */
  premiumOrderId: string | null
  /** 허브 이용권이 있는 결혼 · 돌에서 파생된 청첩장 모임 · 감사장 */
  derivedPremium: boolean
  /** 모임(결혼 · 돌 · 감사장 아닌 행사)인가 — 연말 이벤트 판단 */
  isMeetup: boolean
  /** 가족 초대(kids) — 결제 · 허브 조회와 상관없이 무료 규칙. 하단 문구 숨기기 불가가 결제 꺼짐 때도 유지되도록 맨 먼저 판단 */
  isKids?: boolean
}): { plan: Plan; basis: PlanBasis } {
  const now = input.now ?? new Date()
  if (input.isKids) return { plan: 'kids', basis: 'kids-free' }
  // 1. 결제 시작 전 → 모두 프리미엄
  if (!input.liveAt || now.getTime() < input.liveAt.getTime())
    return { plan: 'premium', basis: 'payments-off' }
  // 2~4. 허브 이용권 · 파생 · 옛 결제
  if (input.premiumHub) return { plan: 'premium', basis: 'hub' }
  if (input.derivedPremium) return { plan: 'premium', basis: 'parent' }
  if (input.premiumOrderId) return { plan: 'premium', basis: 'old-order' }
  const created = new Date(input.createdAt).getTime()
  // 5. 결제 시작 전에 만든 초대장은 소급하지 않고 premium
  if (created < input.liveAt.getTime()) return { plan: 'premium', basis: 'before-live' }
  // 6. 모임 연말 이벤트 (하단 문구 숨기기 제외)
  if (input.isMeetup && created <= MEETUP_EVENT_UNTIL.getTime())
    return { plan: 'event', basis: 'meetup-event' }
  return { plan: 'free', basis: 'free' }
}

export function resolvePlan(input: Parameters<typeof planDecision>[0]): Plan {
  return planDecision(input).plan
}

/**
 * 블록 스키마가 받아 주는 사진첩 최대 장수. 프리미엄 photoLimit과 같게 둘 것
 * (스키마 상한이 photoLimit보다 작으면 올린 사진을 저장하지 못함).
 */
export const PHOTO_LIMIT_CAP = 60

/**
 * 편집기에서 올릴 수 있는 사진 수. 무료여도 PHOTO_LIMIT_CAP장까지 올려 보고 미리 볼 수 있다
 * ('써 보고 발행할 때 결제'). 플랜 한도(photoLimit)를 넘는 사진은 발행할 때 결제하거나 숨김 선택.
 * 로그인 없이 만드는 중(anonymous)이면 그대로 3장.
 */
export function editorPhotoLimit(anonymous?: boolean): number {
  return anonymous ? ANONYMOUS_PHOTO_LIMIT : PHOTO_LIMIT_CAP
}

/** 프리미엄 기능 하나 (발행 전 점검 · 미리보기 안내에 보이는 이름) */
export interface PremiumFeature {
  key: 'cover' | 'envelope' | 'effect' | 'photos' | 'madeWith'
  label: string
}

type FeatureBlock = { type: string; visible: boolean; config: unknown }

/**
 * 이 초대장이 켜 둔 프리미엄 기능 중 `ent`(이 초대장의 이용권)에 없는 것들.
 * 비어 있으면 그대로 발행해도 된다. 목록은 설정값을 지우지 않는다 — 발행 때 '끄고 발행'을 고르면
 * 하객 화면에서만 무료 모양으로 보이고(coverTemplateLocked · introEffects · trimGuestPhotos · canHideMadeWith),
 * 나중에 결제하면 설정 그대로 켜진다.
 */
export function lockedPremiumFeatures(
  doc: { blocks: FeatureBlock[]; hideMadeWith: boolean; shareImageId?: string | null },
  ent: Entitlements,
): PremiumFeature[] {
  const out: PremiumFeature[] = []
  const cover = doc.blocks.find((b) => b.type === 'cover' && b.visible)?.config as
    | { layout?: string; template?: string; intro?: string; effect?: string }
    | undefined
  if (cover?.layout === 'template' && cover.template && coverTemplateLocked(cover.template, ent))
    out.push({ key: 'cover', label: `${cover.template === 'a' ? '1안' : cover.template === 'c' ? '3안' : cover.template} 표지` })
  // 봉투: 디자인 표지 · 크리스마스 표지만(결혼 1 · 2 · 3안은 효과만). 효과: 템플릿 · 디자인 표지
  const envelopeCover = cover?.layout === 'design' || (cover?.layout === 'template' && cover.template === 'x')
  if ((cover?.layout === 'template' || cover?.layout === 'design') && !ent.introEffects) {
    if (envelopeCover && cover.intro && cover.intro !== 'none')
      out.push({ key: 'envelope', label: `봉투 열기(${INTRO_NAMES[cover.intro] ?? cover.intro})` })
    if (cover.effect && cover.effect !== 'none')
      out.push({ key: 'effect', label: `떨어지는 효과(${EFFECT_NAMES[cover.effect] ?? cover.effect})` })
  }
  const ids = new Set(
    [...collectMediaRefs(doc.blocks.filter((b) => b.visible)).map((r) => r.id), ...(doc.shareImageId ? [doc.shareImageId] : [])],
  )
  if (ids.size > ent.photoLimit)
    out.push({ key: 'photos', label: `사진 ${ids.size}장 (${ent.photoLimit}장까지 무료)` })
  if (doc.hideMadeWith && !ent.canHideMadeWith) out.push({ key: 'madeWith', label: '하단 문구 숨기기' })
  return out
}

const INTRO_NAMES: Record<string, string> = { seal: '도장 봉투', door: '리본 카드', book: '책 표지' }
const EFFECT_NAMES: Record<string, string> = {
  petal: '꽃잎',
  snow: '눈',
  party: '풍선 · 색종이',
  bubble: '비눗방울',
  leaf: '잎사귀',
  ginkgo: '은행잎',
}

/**
 * 하객 화면: 이용권의 사진 한도를 넘는 사진첩 사진은 숨긴다(앞에서부터 limit장만, 지우지 않음).
 * 표지 · 공유 카드 사진을 먼저 세고, 남은 칸을 사진첩이 순서대로 채운다.
 */
export function trimGuestPhotos<B extends { type: string; config: unknown }>(
  blocks: B[],
  shareImageId: string | null | undefined,
  limit: number,
): B[] {
  const used = new Set<string>(shareImageId ? [shareImageId] : [])
  for (const b of blocks) {
    if (b.type === 'cover') {
      const img = (b.config as { image?: { id: string } | null }).image
      if (img) used.add(img.id)
    }
  }
  return blocks.map((b) => {
    if (b.type !== 'gallery') return b
    const images = (b.config as { images?: { id: string }[] }).images ?? []
    const kept = images.filter((img) => {
      if (used.has(img.id)) return true
      if (used.size >= limit) return false
      used.add(img.id)
      return true
    })
    return kept.length === images.length ? b : { ...b, config: { ...(b.config as object), images: kept } }
  })
}
