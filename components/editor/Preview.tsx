'use client'

import { useEffect, useRef, useState } from 'react'

import BlockRenderer from '@/components/blocks/BlockRenderer'
import type { BlockContext } from '@/components/blocks/types'
import type { Block } from '@/shared/blocks'
import type { EditorBlock, InvitationMeta } from '@/shared/invitation'
import type { PremiumFeature } from '@/shared/entitlements'
import { FONTS } from '@/shared/fonts'
import { designCoverOf } from '@/shared/covers'
import { resolveFont, themeStyle } from '@/shared/themes'

import styles from './Editor.module.scss'

export default function Preview({
  meta,
  blocks,
  slug,
  mediaBaseUrl,
  kakaoJsKey,
  published,
  locked,
  payHref,
  onCheck,
}: {
  meta: InvitationMeta
  blocks: EditorBlock[]
  slug: string
  mediaBaseUrl: string
  kakaoJsKey: string
  /** 발행 전이면 옅은 SAMPLE 표시를 깔아 캡처본이 진짜 초대장으로 쓰이지 않게 함 */
  published: boolean
  /** 이용권에 없는 프리미엄 기능을 켜 둔 경우: 미리보기는 그대로 보여 주되 SAMPLE 표시 + 안내 */
  locked: PremiumFeature[]
  payHref: string | null
  /** 발행 전 점검 열기 (발행 전일 때만) */
  onCheck?: () => void
}) {
  const ctx: BlockContext = {
    slug,
    eventType: meta.eventType,
    title: meta.title,
    eventAt: meta.eventAt,
    mediaBaseUrl,
    kakaoJsKey,
    // 미리보기는 누구나 모든 프리미엄 기능을 써 볼 수 있다 (발행할 때만 결제)
    introEffects: true,
    coverTemplates: true,
    preview: true,
  }
  const fontCss = FONTS[resolveFont(meta.theme, meta.font)].css
  const view = blocks.map((b, position) => ({ ...b, position }) as Block)
  // 봉투 · 효과를 처음부터 다시 보기 (표지 블록을 새로 그림)
  const [play, setPlay] = useState(0)
  // 미리보기 틀(PC: 스크롤되는 휴대폰 틀)의 높이를 --cover-h로 줘서 표지가 틀을 꽉 채우게 한다.
  // 모바일(틀이 따로 스크롤되지 않음)은 화면 높이(100svh) 그대로.
  const screenRef = useRef<HTMLDivElement>(null)
  const [frameH, setFrameH] = useState<number | null>(null)
  useEffect(() => {
    const frame = screenRef.current?.parentElement
    if (!frame) return
    const measure = () => {
      const oy = getComputedStyle(frame).overflowY
      setFrameH(oy === 'auto' || oy === 'scroll' ? frame.clientHeight : null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(frame)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  const cover = view.find((b) => b.type === 'cover' && b.visible)
  const hasIntro =
    cover?.type === 'cover' &&
    (cover.config.layout === 'design' || cover.config.layout === 'template') &&
    ((cover.config.intro !== 'none' && (cover.config.layout === 'design' || cover.config.template === 'x')) ||
      cover.config.effect !== 'none')
  return (
    <div
      ref={screenRef}
      className={styles.previewScreen}
      style={{
        ...themeStyle(meta.theme, meta.font, designCoverOf(view)),
        ...(frameH ? ({ '--cover-h': `${frameH}px`, '--fall': `${frameH}px` } as React.CSSProperties) : {}),
      }}
    >
      {fontCss ? <link rel="stylesheet" href={fontCss} precedence="font" /> : null}
      {hasIntro && locked.length === 0 ? (
        <button
          type="button"
          className={styles.replayPreview}
          onClick={() => setPlay((n) => n + 1)}
        >
          ↻ 다시 재생
        </button>
      ) : null}
      {published && locked.length === 0 ? null : <div className={styles.sampleMark} aria-hidden="true" />}
      {locked.length > 0 ? (
        <div className={styles.coverLock} role="status" data-testid="preview-premium">
          <strong>프리미엄 기능을 써 보는 중이에요</strong>
          <span>
            {locked.map((f) => f.label).join(' · ')}
            {published
              ? ' — 하객 화면에는 결제하기 전까지 반영되지 않아요.'
              : ' — 미리보기는 누구나 볼 수 있고, 발행할 때만 결제가 필요해요.'}
          </span>
          <div>
            {payHref ? <a href={payHref}>프리미엄 결제하기</a> : null}
            {hasIntro ? (
              <button type="button" onClick={() => setPlay((n) => n + 1)}>
                ↻ 다시 재생
              </button>
            ) : null}
            {onCheck ? (
              <button type="button" onClick={onCheck}>
                발행 전 점검
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <div key={play}>
        <BlockRenderer blocks={view} ctx={ctx} />
      </div>
      {meta.share.hideMadeWith ? null : (
        <p className={styles.previewMadeWith} data-testid="preview-made-with">
          dearday로 만든 초대장
        </p>
      )}
      {view.every((b) => !b.visible) ? (
        <p className={styles.previewEmpty}>보이는 블록이 없어요.</p>
      ) : null}
    </div>
  )
}
