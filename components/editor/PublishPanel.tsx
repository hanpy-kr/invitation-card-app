'use client'

import { findCover } from '@/shared/covers'
import { useState } from 'react'

import type { EditorBlock, InvitationMeta } from '@/shared/invitation'
import { loadKakaoSdk } from '@/shared/kakao-sdk'
import type { ShareOverride } from '@/shared/blocks'
import {
  absolute,
  acceptsRsvp,
  kakaoFeed,
  shareDescription,
  shareImagePath,
  shareTitle,
} from '@/shared/share'
import { KIDS_DATE_ERROR, isKidsDateOk } from '@/shared/kids'
import { hasPlaceholder } from '@/shared/templates'
import { parseYoutubeId } from '@/shared/video'
import { isDateVoting, usableOptions } from '@/shared/vote'

import { formatWon, REFUND_NOTICE } from '@/shared/pricing'
import { useShareGuard } from '@/components/shared/ShareGuard'
import { PLAN_FEATURES, type PremiumFeature } from '@/shared/entitlements'

import { api } from '../ui/api'
import MinorNotice from '@/components/ui/MinorNotice'
import styles from './Editor.module.scss'
import ShareCard from './ShareCard'

type Props = {
  id: string
  slug: string
  status: 'draft' | 'published'
  meta: InvitationMeta
  blocks: EditorBlock[]
  siteUrl: string
  mediaBaseUrl: string
  kakaoJsKey: string
  flush: () => Promise<boolean>
  onStatus: (s: 'draft' | 'published') => void
  onShare: (fn: (s: ShareOverride) => ShareOverride) => void
  onClose: () => void
  /** 로그인 없이 만든 초대장 — 발행하려면 카카오 로그인 */
  anonymous: boolean
  /** 프리미엄 하단 문구 숨기기 가능 */
  canHideMadeWith: boolean
  /** 결제가 열려 있고 아직 프리미엄이 아닐 때만 값이 있음 */
  upsell: { price: number | null; openSale: boolean; event: boolean } | null
  /** 결제한 초대장이고 아직 전액 환불 가능(공유 전): 처음 공유할 때 확인 창 */
  shareGuard: boolean
  /** 이용권에 없는데 켜 둔 프리미엄 기능: 발행 전 점검에서 결제 또는 끄고 발행 */
  locked: PremiumFeature[]
}

/** 발행 · 링크 복사 · 공유 시트 */
export default function PublishPanel(props: Props) {
  const { id, slug, status, siteUrl, flush, onStatus, onClose, kakaoJsKey } = props
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const url = `${siteUrl}/i/${slug}`
  const guard = useShareGuard(id, props.shareGuard)

  async function setPublished(published: boolean, withoutPremium = false) {
    setBusy(true)
    setMessage('')
    try {
      if (!(await flush()))
        throw new Error('저장하지 못해서 발행할 수 없어요. 잠시 후 다시 시도해 주세요.')
      const res = await api<{ status: 'draft' | 'published' }>(`/api/invitations/${id}/publish`, {
        body: { published, ...(withoutPremium ? { withoutPremium: true } : {}) },
      })
      onStatus(res.status)
    } catch (err) {
      setMessage((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const card = { ...props.meta, blocks: props.blocks }
  const title = shareTitle(card)
  const description = shareDescription(card)
  const warnings = checkBeforePublish(props.meta, props.blocks)
  // 가족 초대: 날짜가 오늘 · 내일 · 모레가 아니면 발행을 막는다(서버도 같은 규칙으로 400)
  const kidsDateBlocked =
    props.meta.eventType === 'kids' && status === 'draft' && !isKidsDateOk(props.meta.eventAt)
  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  async function shareKakao() {
    setMessage('')
    try {
      const Kakao = await loadKakaoSdk(kakaoJsKey)
      Kakao.Share.sendDefault(
        kakaoFeed({
          url,
          title,
          description,
          imageUrl: absolute(siteUrl, shareImagePath(card, props.mediaBaseUrl)),
          rsvp: acceptsRsvp(props.blocks),
          kids: props.meta.eventType === 'kids',
        }),
      )
    } catch {
      setMessage('카카오톡 공유를 열지 못했어요. 링크를 복사해서 보내 주세요.')
    }
  }

  async function shareSystem() {
    try {
      await navigator.share({ title, text: description, url })
    } catch {
      // 사용자가 닫은 경우 등은 무시
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setMessage('링크를 복사했어요.')
    } catch {
      window.prompt('아래 링크를 복사하세요.', url)
    }
  }

  return (
    <div className={styles.sheetDim} onClick={onClose}>
      {guard.dialog}
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={status === 'published' ? '공유하기' : '발행하기'}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className={styles.sheetClose} aria-label="닫기" onClick={onClose}>
          ✕
        </button>
        {status === 'draft' ? (
          <>
            <h2>초대장을 발행할까요?</h2>
            <p className={styles.sheetDesc}>
              발행하면 링크를 받은 누구나 볼 수 있어요. 발행한 뒤에도 고친 내용은 바로 반영돼요.
            </p>
            <ShareCard
              meta={props.meta}
              blocks={props.blocks}
              mediaBaseUrl={props.mediaBaseUrl}
              onShare={props.onShare}
            />
            {props.locked.length > 0 ? (
              <section className={styles.premiumCheck} data-testid="premium-check" aria-label="프리미엄 기능 점검">
                <strong>켜 둔 프리미엄 기능</strong>
                <ul>
                  {props.locked.map((f) => (
                    <li key={f.key}>{f.label}</li>
                  ))}
                </ul>
                <p>
                  발행하려면 프리미엄을 결제하거나, 프리미엄 기능을 끄고 발행해 주세요. 끄고 발행해도
                  설정은 지워지지 않고 하객 화면에서만 무료 모양으로 보여요(표지는 2안
                  {props.locked.some((f) => f.key === 'photos') ? ' · 사진은 앞의 10장만' : ''}
                  {props.locked.some((f) => f.key === 'madeWith') ? ' · 하단 문구는 보임' : ''}). 나중에
                  결제하면 그대로 켜져요.
                </p>
                {props.upsell && props.upsell.price !== null ? (
                  <a className={styles.premiumBtn} href={`/pay/${id}`}>
                    프리미엄 결제하기 · {formatWon(props.upsell.price)}
                  </a>
                ) : (
                  <span className={styles.premiumBtn} aria-disabled="true" style={{ opacity: 0.45 }}>
                    프리미엄 결제하기 (준비 중)
                  </span>
                )}
                {props.upsell && props.upsell.price !== null ? (
                  <>
                    <p>초대장 1개당 1회 결제 · 부가세 포함. {REFUND_NOTICE}</p>
                    <MinorNotice />
                  </>
                ) : null}
                {!props.anonymous ? (
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={busy}
                    onClick={() => setPublished(true, true)}
                  >
                    {busy ? '발행하는 중…' : '프리미엄 기능 끄고 발행'}
                  </button>
                ) : null}
              </section>
            ) : null}
            {props.locked.length === 0 ? <PremiumBlock id={id} upsell={props.upsell} /> : null}
            {kidsDateBlocked ? (
              <p className={styles.sheetMsg} role="alert" data-testid="kids-date-block">
                {KIDS_DATE_ERROR}
              </p>
            ) : props.meta.eventType === 'kids' ? (
              <p className={styles.sheetDesc}>발행하고 3일이 지나면 하객 화면이 닫혀요.</p>
            ) : null}
            {warnings.length > 0 ? (
              <ul className={styles.warnings} aria-label="발행 전에 확인해 보세요">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
            {props.anonymous ? (
              <>
                <p className={styles.sheetDesc}>
                  지금은 로그인 없이 만드는 중이에요. 카카오로 로그인하면 만든 초대장이 내 계정에
                  저장되고 바로 발행할 수 있어요. (로그인하지 않은 초대장은 7일 뒤 지워져요)
                </p>
                <a
                  className={styles.kakaoBtn}
                  href={`/api/auth/kakao/login?next=${encodeURIComponent(`/edit/${id}`)}`}
                  onClick={async (e) => {
                    // 저장을 마친 뒤 로그인으로 (고친 내용이 날아가지 않게)
                    e.preventDefault()
                    const href = e.currentTarget.href
                    await flush()
                    window.location.href = href
                  }}
                >
                  카카오로 로그인하고 발행하기
                </a>
              </>
            ) : props.locked.length > 0 ? null : (
              <button
                type="button"
                className={styles.primary}
                disabled={busy || kidsDateBlocked}
                onClick={() => setPublished(true)}
              >
                {busy ? '발행하는 중…' : '발행하기'}
              </button>
            )}
          </>
        ) : (
          <>
            <h2>초대장이 발행됐어요</h2>
            <div className={styles.linkBox}>
              <input
                readOnly
                value={url}
                aria-label="초대장 주소"
                onFocus={(e) => e.target.select()}
              />
              <button type="button" onClick={() => guard.run(copy)}>
                복사
              </button>
            </div>
            <ShareCard
              meta={props.meta}
              blocks={props.blocks}
              mediaBaseUrl={props.mediaBaseUrl}
              onShare={props.onShare}
            />
            {kakaoJsKey ? (
              <button type="button" className={styles.kakaoBtn} onClick={() => guard.run(shareKakao)}>
                카카오톡으로 보내기
              </button>
            ) : null}
            <div className={styles.shareRow}>
              {canWebShare ? (
                <button type="button" className={styles.secondary} onClick={() => guard.run(shareSystem)}>
                  다른 앱으로 공유
                </button>
              ) : null}
              <a href={url} target="_blank" rel="noopener noreferrer" className={styles.secondary}>
                초대장 열어 보기
              </a>
            </div>
            <PremiumBlock id={id} upsell={props.upsell} />
            <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={props.meta.share.hideMadeWith}
                  onChange={(e) => props.onShare((s) => ({ ...s, hideMadeWith: e.target.checked }))}
                />
                <span>
                  하단 &lsquo;dearday로 만들었어요&rsquo; 문구 숨기기
                  {!props.canHideMadeWith ? <em className={styles.premiumTag}>프리미엄 기능</em> : null}
                </span>
            </label>
            <button
              type="button"
              className={styles.textBtn}
              disabled={busy}
              onClick={() => {
                if (window.confirm('발행을 취소할까요? 링크로 들어와도 초대장이 보이지 않아요.')) {
                  void setPublished(false)
                }
              }}
            >
              발행 취소
            </button>
          </>
        )}
        {message ? (
          <p className={styles.sheetMsg} role="status">
            {message}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** 발행 전에 빠뜨리기 쉬운 것들 (발행은 막지 않음) */
function checkBeforePublish(meta: InvitationMeta, blocks: EditorBlock[]): string[] {
  const out: string[] = []
  const texts = [meta.title, ...blocks.filter((b) => b.visible).flatMap((b) => stringsIn(b.config))]
  if (texts.some(hasPlaceholder)) out.push('[신랑 이름] 같은 예시 문구가 아직 남아 있어요.')
  if (!meta.eventAt && !isDateVoting(blocks)) out.push('행사 날짜를 아직 정하지 않았어요.')
  for (const b of blocks) {
    if (!b.visible) continue
    if (b.type === 'cover' && b.config.layout === 'photo' && !b.config.image) {
      out.push('표지 사진이 비어 있어요.')
    }
    if (b.type === 'cover' && b.config.layout === 'design' && !findCover(b.config.designKey)) {
      out.push('표지 디자인을 고르지 않았어요 (글자만 표지로 나와요).')
    }
    if (b.type === 'location' && meta.eventType !== 'kids' && !b.config.address) out.push('오시는 길에 주소가 비어 있어요.')
    if (b.type === 'gallery' && b.config.images.length === 0)
      out.push('사진첩에 사진이 없어요 (빈 블록은 안 보여요).')
    if (b.type === 'account' && !b.config.groups.some((g) => g.accounts.some((a) => a.number)))
      out.push('계좌 블록에 계좌번호가 없어요 (빈 블록은 안 보여요).')
    if (b.type === 'vote' && usableOptions(b.config).length < 2)
      out.push('투표 후보가 2개보다 적어요.')
    if (b.type === 'contact' && !b.config.people.some((p) => p.phone))
      out.push('연락하기 블록에 전화번호가 없어요 (빈 블록은 안 보여요).')
    if (b.type === 'video' && !parseYoutubeId(b.config.url))
      out.push('영상 블록의 유튜브 주소를 알아볼 수 없어요 (안 보여요).')
    if (b.type === 'music' && !b.config.audio) out.push('배경음악 파일이 없어요 (안 보여요).')
    if (b.type === 'timeline' && !b.config.items.some((it) => it.time || it.title || it.body))
      out.push('진행 순서 블록이 비어 있어요 (빈 블록은 안 보여요).')
    if (b.type === 'bring' && !b.config.items.some((it) => it.name.trim()))
      out.push('나눠 맡기 블록에 항목이 없어요 (빈 블록은 안 보여요).')
    if (b.type === 'notice' && !b.config.items.some((it) => it.title || it.body))
      out.push('안내 블록이 비어 있어요 (빈 블록은 안 보여요).')
  }
  return out
}

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(stringsIn)
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringsIn)
  return []
}

/** 프리미엄 안내 · 결제 버튼. 결제가 열려 있고 아직 프리미엄이 아닐 때만 보임 */
function PremiumBlock({ id, upsell }: { id: string; upsell: { price: number | null; openSale: boolean; event: boolean } | null }) {
  if (!upsell) return null
  const f = PLAN_FEATURES.premium
  if (upsell.event)
    // 모임 이벤트 무료분: 사진 · 봉투 · 효과는 이미 열려 있어, 결제하면 더 열리는 것만 보여 준다
    return (
      <section className={styles.premium} aria-label="프리미엄 안내">
        <strong>
          하단 문구 숨기기는 프리미엄에서만 돼요
          {upsell.price === null ? '' : ` · ${formatWon(upsell.price)}`}
        </strong>
        <p>초대장 1개당 1회 결제 · 부가세 포함. {REFUND_NOTICE}</p>
        {upsell.price === null ? (
          <span className={styles.premiumBtn} aria-disabled="true" style={{ opacity: 0.45 }}>
            프리미엄 결제하기
          </span>
        ) : (
          <a className={styles.premiumBtn} href={`/pay/${id}`}>
            프리미엄 결제하기
          </a>
        )}
        {upsell.price === null ? null : <MinorNotice />}
      </section>
    )
  return (
    <section className={styles.premium} aria-label="프리미엄 안내">
      <strong>
        프리미엄{' '}
        {upsell.price === null ? '가격을 불러오지 못했어요' : formatWon(upsell.price)}
      </strong>
      {upsell.openSale && upsell.price !== null ? (
        <p>오픈 특가 (결혼 표지 템플릿 출시 전까지)</p>
      ) : null}
      <ul>
        <li>봉투 열기 3종 · 떨어지는 효과 6종이 하객에게 보여요</li>
        <li>사진을 초대장당 {f.photoLimit}장까지 올릴 수 있어요 (무료 {PLAN_FEATURES.free.photoLimit}장)</li>
        <li>하단 &lsquo;dearday로 만들었어요&rsquo; 문구를 숨길 수 있어요</li>
      </ul>
      <p>초대장 1개당 1회 결제 · 부가세 포함. {REFUND_NOTICE}</p>
      {upsell.price === null ? (
        <span className={styles.premiumBtn} aria-disabled="true" style={{ opacity: 0.45 }}>
          프리미엄 결제하기
        </span>
      ) : (
        <a className={styles.premiumBtn} href={`/pay/${id}`}>
          프리미엄 결제하기
        </a>
      )}
      {upsell.price === null ? null : <MinorNotice />}
    </section>
  )
}
