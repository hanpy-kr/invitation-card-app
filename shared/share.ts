import { EVENT_TYPE_LABELS, type EventType } from './blocks'
import { formatEventDateTime, formatKoShort, formatTime } from './date'
import { coverShareSrc, findCover } from './covers'
import { mediaSrc, shareKey } from './media'
import { isDateVoting } from './vote'
import { kidsCardTitle, kidsWhenLabel } from './kids'

/** OG 태그와 카카오 공유 카드가 같은 제목 · 설명 · 이미지를 쓰도록 한 곳에서 만든다 */
type ShareBlock = { type: string; visible: boolean; config: unknown }

export type ShareInput = {
  title: string
  eventType: EventType
  eventAt: string | null
  blocks: ShareBlock[]
  /** 주최자가 직접 지정한 카드 (비어 있는 칸은 자동) */
  share?: { title: string; description: string; image: PhotoRef | null }
}

/** 가족 초대: 인사말 블록에 적은 아이 이름들 */
function kidsChildrenOf(blocks: ShareBlock[]): string[] {
  const g = blocks.find((b) => b.type === 'greeting')
  const c = (g?.config as { children?: string[] } | undefined)?.children
  return Array.isArray(c) ? c : []
}

export function shareTitle(inv: ShareInput): string {
  if (inv.eventType === 'kids' && !inv.share?.title) return kidsCardTitle(kidsChildrenOf(inv.blocks))
  return inv.share?.title || inv.title || EVENT_TYPE_LABELS[inv.eventType]
}

export function shareDescription(inv: ShareInput): string {
  if (inv.share?.description) return inv.share.description
  // 가족 초대: '오늘 저녁 7시 · 우리 집' (장소 이름은 주최자가 적은 글자만, 주소 · 지도는 쓰지 않음)
  if (inv.eventType === 'kids') {
    const loc = inv.blocks.find((b) => b.type === 'location' && b.visible)
    const place = loc ? (loc.config as { placeName?: string }).placeName : ''
    return [inv.eventAt ? kidsWhenLabel(inv.eventAt) : '', place].filter(Boolean).join(' · ') || '답장을 기다려요'
  }
  // 크리스마스 파티 기본 문구: '12월 24일 (목) 오후 7시 · 참석 여부와 가져올 것을 알려 주세요' (나눠 맡기가 숨김이면 '가져올 것' 뺌)
  if (inv.eventType === 'christmas' && !isDateVoting(inv.blocks)) {
    const bring = inv.blocks.some((b) => b.type === 'bring' && b.visible)
    const ask = bring ? '참석 여부와 가져올 것을 알려 주세요' : '참석 여부를 알려 주세요'
    return inv.eventAt ? `${formatKoShort(inv.eventAt)} · ${ask}` : ask
  }
  const location = inv.blocks.find((b) => b.type === 'location' && b.visible)
  const place = location ? (location.config as { placeName?: string }).placeName : ''
  const when = isDateVoting(inv.blocks)
    ? '날짜 투표 중'
    : inv.eventAt
      ? formatEventDateTime(inv.eventAt)
      : ''
  const text = [when, place].filter(Boolean).join(' · ')
  return text || `${EVENT_TYPE_LABELS[inv.eventType]}에 초대합니다.`
}

type PhotoRef = { key: string; share?: boolean }

/** 카카오 스크랩은 JPG/JPEG/PNG만 읽는다 */
const KAKAO_READABLE = /\.(jpe?g|png)$/i

/**
 * 공유 카드에 쓸 사진 주소. 없으면 null.
 * - JPEG 사본이 있으면 사본
 * - 사본이 없는 예전 사진: 원본이 JPG/PNG면 원본, webp면 쓸 수 없음(카톡 카드가 비어 보임)
 */
function sharePhoto(ref: PhotoRef, mediaBaseUrl: string): string | null {
  if (ref.share) return mediaSrc(mediaBaseUrl, shareKey(ref.key))
  if (KAKAO_READABLE.test(ref.key)) return mediaSrc(mediaBaseUrl, ref.key)
  return null
}

/**
 * 공유 카드 · og:image: 표지 사진 → 사진첩 사진 순서로 카톡에서 보이는 첫 사진,
 * 사진이 없으면 디자인 표지 그림, 그것도 없으면 행사 종류별 기본 이미지(PNG). 상대 경로일 수 있음
 */
export function shareImagePath(inv: ShareInput, mediaBaseUrl: string): string {
  const candidates: PhotoRef[] = inv.share?.image ? [inv.share.image] : []
  for (const b of inv.blocks) {
    if (!b.visible) continue
    const c = b.config as { layout?: string; image?: PhotoRef | null }
    if (b.type === 'cover' && c.layout === 'photo' && c.image) candidates.push(c.image)
  }
  for (const b of inv.blocks) {
    if (!b.visible || b.type !== 'gallery') continue
    candidates.push(...((b.config as { images?: PhotoRef[] }).images ?? []))
  }
  for (const ref of candidates) {
    const src = sharePhoto(ref, mediaBaseUrl)
    if (src) return src
  }
  // 사진이 없으면 디자인 표지 그림 (JPEG 사본)
  for (const b of inv.blocks) {
    if (!b.visible || b.type !== 'cover') continue
    const c = b.config as { layout?: string; designKey?: string | null }
    const design = c.layout === 'design' ? findCover(c.designKey) : undefined
    if (design) return coverShareSrc(design)
  }
  return `/og/${inv.eventType}`
}

/** 참석 응답을 받는 중인지 (보이는 참석 블록이 있음) → 카톡 카드에 [참석 여부 알리기] 버튼 */
export function acceptsRsvp(blocks: ShareBlock[]): boolean {
  return blocks.some((b) => b.type === 'rsvp' && b.visible)
}

export type KakaoFeed = {
  objectType: 'feed'
  content: {
    title: string
    description: string
    imageUrl: string
    link: { mobileWebUrl: string; webUrl: string }
  }
  buttons: { title: string; link: { mobileWebUrl: string; webUrl: string } }[]
}

/**
 * Kakao.Share.sendDefault에 넘길 카드. 주최자 공유 · 하객의 '친구에게 공유'가 같은 카드를 쓴다.
 * 참석 버튼 링크는 해시(#) 대신 쿼리(?go=rsvp) — 카카오가 해시를 떼는 경우가 있어서
 */
export function kakaoFeed(opts: {
  url: string
  title: string
  description: string
  imageUrl: string
  rsvp: boolean
  /** 가족 초대: 버튼 글자가 [초대장 열기] [바로 답장하기] */
  kids?: boolean
}): KakaoFeed {
  const link = { mobileWebUrl: opts.url, webUrl: opts.url }
  const rsvpUrl = `${opts.url}?go=rsvp`
  return {
    objectType: 'feed',
    content: { title: opts.title, description: opts.description, imageUrl: opts.imageUrl, link },
    buttons: [
      { title: opts.kids ? '초대장 열기' : '초대장 보기', link },
      ...(opts.rsvp
        ? [{ title: opts.kids ? '바로 답장하기' : '참석 여부 알리기', link: { mobileWebUrl: rsvpUrl, webUrl: rsvpUrl } }]
        : []),
    ],
  }
}

/**
 * 대시보드 '다시 보내기' 카드 — 주최자가 단톡방에 다시 보내는 카카오 카드(서버 발송 아님).
 * reminder: 응답 안 한 분께 · dayBefore: 행사 전날 안내
 */
export function resendFeed(
  kind: 'reminder' | 'dayBefore',
  inv: ShareInput,
  opts: { url: string; imageUrl: string; deadline: string | null },
): KakaoFeed {
  const title = shareTitle(inv)
  const link = { mobileWebUrl: opts.url, webUrl: opts.url }
  const rsvpUrl = `${opts.url}?go=rsvp`
  const rsvp = { title: '참석 여부 알리기', link: { mobileWebUrl: rsvpUrl, webUrl: rsvpUrl } }
  // 가족 초대 다시 보내기: '아직 답장이 없어요!'
  if (inv.eventType === 'kids' && kind === 'reminder')
    return {
      objectType: 'feed',
      content: {
        title: '아직 답장이 없어요!',
        description: shareDescription(inv),
        imageUrl: opts.imageUrl,
        link: { mobileWebUrl: rsvpUrl, webUrl: rsvpUrl },
      },
      buttons: [
        { title: '바로 답장하기', link: { mobileWebUrl: rsvpUrl, webUrl: rsvpUrl } },
        { title: '초대장 열기', link },
      ],
    }
  if (kind === 'reminder') {
    const [, m, d] = (opts.deadline ?? '').split('-').map(Number)
    return {
      objectType: 'feed',
      content: {
        title: `참석 여부를 알려 주세요 · ${title}`,
        description: opts.deadline
          ? `${m}월 ${d}일까지 알려 주시면 준비에 큰 도움이 돼요.`
          : '아직 응답 전이라면 지금 알려 주세요.',
        imageUrl: opts.imageUrl,
        link: { mobileWebUrl: rsvpUrl, webUrl: rsvpUrl },
      },
      buttons: [rsvp, { title: '초대장 보기', link }],
    }
  }
  const place = inv.blocks.find((b) => b.type === 'location' && b.visible)
  const placeName = place ? (place.config as { placeName?: string }).placeName : ''
  const when = inv.eventAt ? `내일 ${formatTime(inv.eventAt)}` : '내일'
  return {
    objectType: 'feed',
    content: {
      title: `내일 만나요 · ${title}`,
      description: [when, placeName].filter(Boolean).join(' · '),
      imageUrl: opts.imageUrl,
      link,
    },
    buttons: [{ title: '초대장 · 길 찾기', link }],
  }
}

export function absolute(siteUrl: string, pathOrUrl: string): string {
  return /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${siteUrl.replace(/\/+$/, '')}${pathOrUrl}`
}
