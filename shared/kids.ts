/**
 * 가족 초대('아빠 빨리 오세요', event_type 'kids') 규칙. 순수 함수 — 서버 · 편집기 · 화면 공용.
 * 무료 · 발행 후 72시간 · 날짜는 오늘~모레(KST) · 계정당 만료 안 된 1개. dearday/FAMILY-INVITE.md
 */
export const KIDS_HOURS = 72
export const KIDS_LABEL = '가족 초대'
export const KIDS_SUB = '아빠 빨리 오세요 · 할머니 놀러 오세요'
export const KIDS_RECIPIENTS = ['아빠', '엄마', '할머니', '할아버지'] as const
export const KIDS_DEFAULT_RECIPIENT = '아빠'
export const KIDS_MAX_CHILDREN = 3
export const KIDS_PRICE_NOTE = '가족 초대: 무료 · 발행 후 3일 · 동시에 1개'
export const KIDS_EXPIRED_COPY = '3일이 지나 닫힌 초대장이에요'
export const KIDS_EDITOR_NOTICE =
  '링크를 받은 누구나 볼 수 있어요. 3일 뒤 닫혀요. 아이 얼굴 · 학교 · 집 주소는 넣지 않는 걸 권해요.'

const KST = 9 * 60 * 60 * 1000
const DAY = 24 * 60 * 60 * 1000

/** 발행 시각 + 72시간. 아직 발행 전이면 null */
export function kidsExpiresAt(publishedAt: Date | string | null | undefined): Date | null {
  if (!publishedAt) return null
  return new Date(new Date(publishedAt).getTime() + KIDS_HOURS * 60 * 60 * 1000)
}

export function isKidsExpired(publishedAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  const at = kidsExpiresAt(publishedAt)
  return !!at && now.getTime() >= at.getTime()
}

/** 닫히기까지 남은 일수(올림). 발행 전 · 만료 후에는 null */
export function kidsDaysLeft(publishedAt: Date | string | null | undefined, now: Date = new Date()): number | null {
  const at = kidsExpiresAt(publishedAt)
  if (!at || now.getTime() >= at.getTime()) return null
  return Math.max(1, Math.ceil((at.getTime() - now.getTime()) / DAY))
}

/** KST 날짜 YYYY-MM-DD */
const kstDay = (d: Date): string => new Date(d.getTime() + KST).toISOString().slice(0, 10)

/** 행사 날짜로 고를 수 있는 날: 오늘 · 내일 · 모레 (KST). [from, to] 모두 YYYY-MM-DD */
export function kidsDateWindow(now: Date = new Date()): { from: string; to: string } {
  return { from: kstDay(now), to: kstDay(new Date(now.getTime() + 2 * DAY)) }
}

export function isKidsDateOk(eventAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!eventAt) return false
  const d = new Date(eventAt)
  if (Number.isNaN(d.getTime())) return false
  const { from, to } = kidsDateWindow(now)
  const day = kstDay(d)
  return day >= from && day <= to
}

export const KIDS_DATE_ERROR = '가족 초대는 오늘 · 내일 · 모레 날짜만 고를 수 있어요.'

/** "지우의" / "지우 · 민준의" — 받침 상관없이 쓰는 소유 표현 */
export function kidsNames(children: readonly string[]): string {
  const list = children.map((c) => c.trim()).filter(Boolean)
  return list.length > 0 ? list.join(' · ') : '아이'
}

const hasBatchim = (word: string): boolean => {
  const ch = word.trim().slice(-1)
  if (!ch) return false
  const code = ch.charCodeAt(0) - 0xac00
  return code >= 0 && code <= 11171 && code % 28 !== 0
}

/** 카톡 카드 제목: "지우의 초대장이 도착했어요" ("지우 · 민준의 …") */
export function kidsCardTitle(children: readonly string[]): string {
  return `${kidsNames(children)}의 초대장이 도착했어요`
}

/** 이름 뒤 조사. 받침 있으면 은/이/을, 없으면 는/가/를 */
export function josa(word: string, kind: 'topic' | 'subject' | 'object'): string {
  const b = hasBatchim(word)
  return kind === 'topic' ? (b ? '은' : '는') : kind === 'subject' ? (b ? '이' : '가') : b ? '을' : '를'
}

/**
 * 추천 문구의 [받는 분] · [아이] 자리를 채운다. 문구는 이름 바로 뒤에 조사가 오지 않게 쓰여 있다
 * ("[받는 분], 빨리 오세요!"). 비어 있으면 대괄호가 남아 발행 전 점검이 알려 준다.
 */
export function fillKidsTokens(text: string, recipient: string, children: readonly string[]): string {
  const r = recipient.trim()
  const c = children.map((x) => x.trim()).filter(Boolean)
  return text
    .replace(/\[받는 분\]/g, r || '[받는 분]')
    .replace(/\[아이\]/g, c.length ? c.join(' · ') : '[아이]')
}

/** '오늘 저녁 7시' / '내일 낮 12시 30분' / '모레 오전 10시' — 오늘 · 내일 · 모레(KST)만 쓰는 가족 초대용. 그 밖의 날은 월 · 일 */
export function kidsWhenLabel(eventAt: Date | string, now: Date = new Date()): string {
  const d = new Date(eventAt)
  const kst = new Date(d.getTime() + KST)
  const diff = Math.round((Date.parse(`${kst.toISOString().slice(0, 10)}T00:00:00Z`) - Date.parse(`${kstDay(now)}T00:00:00Z`)) / DAY)
  const day = diff === 0 ? '오늘' : diff === 1 ? '내일' : diff === 2 ? '모레' : `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일`
  const h = kst.getUTCHours()
  const m = kst.getUTCMinutes()
  const period = h < 6 ? '새벽' : h < 12 ? '오전' : h < 17 ? '낮' : h < 21 ? '저녁' : '밤'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${day} ${period} ${h12}시${m ? ` ${m}분` : ''}`
}

/** 빠른 답장 '조금 늦어요'의 도착 예정 선택지(직접 입력은 자유 글 20자까지) */
export const KIDS_ETA_OPTIONS = ['30분', '1시간'] as const
export const KIDS_NOTE_MAX = 50
export const KIDS_ETA_MAX = 20

/**
 * 빠른 답장(rsvp mode 'quick')의 답을 저장 형태로 다듬는다. 기존 attending + answers 열만 쓴다:
 * answers = { late?: '1', eta?: '1시간', note?: '…' }. 늦는다는 건 attending true + late '1'.
 */
export function cleanQuickAnswers(
  attending: boolean,
  raw: Record<string, string | number>,
): { answers: Record<string, string> } | { error: string } {
  const out: Record<string, string> = {}
  const note = String(raw.note ?? '').trim()
  if (note.length > KIDS_NOTE_MAX) return { error: `한마디는 ${KIDS_NOTE_MAX}자까지예요.` }
  if (attending && String(raw.late ?? '') === '1') {
    out.late = '1'
    const eta = String(raw.eta ?? '').trim()
    if (eta.length > KIDS_ETA_MAX) return { error: '몇 시쯤인지는 20자까지예요.' }
    if (eta) out.eta = eta
  }
  if (note) out.note = note
  return { answers: out }
}

/** 받는 분 · 아이 이름에서 따라 바뀌는 자동 문구 (표지 · 제목 · 미션 제목) */
export function kidsAuto(recipient: string, children: readonly string[]) {
  const r = recipient.trim() || KIDS_DEFAULT_RECIPIENT
  const names = children.map((c) => c.trim()).filter(Boolean)
  const who = names.length ? names.join(' · ') : '[아이 이름]'
  return {
    coverTitle: `${r}, 빨리 오세요!`,
    coverSubtitle: `${who} 드림`,
    metaTitle: `${who}의 초대장`,
    noticeTitle: `${r} 미션`,
  }
}
