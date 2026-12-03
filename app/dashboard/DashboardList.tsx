'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import CoverTemplate from '@/components/blocks/CoverTemplate'
import { copyText } from '@/components/blocks/common/CopyButton'
import { api } from '@/components/ui/api'
import type { CoverTemplateKey } from '@/shared/blocks'
import type { CoverTemplateText } from '@/shared/cover-templates'
import { useShareGuard } from '@/components/shared/ShareGuard'

import CardMenu from './CardMenu'
import styles from './DashboardList.module.scss'

export type CardItem = {
  id: string
  slug: string
  title: string
  eventType: string
  typeLabel: string
  published: boolean
  /** 2027. 12. 26 일요일 */
  dateLabel: string | null
  /** 12.26 */
  shortDate: string | null
  /** 오후 5시 30분 */
  timeLabel: string | null
  /** 날짜 타일용: 26 · DEC · 2027 */
  day: string | null
  monthShort: string | null
  year: string | null
  /** 표지 사진 주소(사진 표지일 때만) */
  cover: string | null
  /** 결혼 템플릿 표지(사진이 없을 때 카드에 줄여서 보임) */
  tpl: { template: CoverTemplateKey; text: CoverTemplateText } | null
  /** D-403 (발행됨 + 행사 전일 때만) */
  dday: string | null
  /** 가족 초대: 'N일 뒤 닫혀요' / '닫힘' 칩 글자 (발행 전 · 다른 종류는 null) */
  kidsChip: { text: string; closed: boolean } | null
  plan: 'paid' | 'perk' | 'refunded' | null
  attendees: number
  responses: number
  /** 참석 응답 수 / 불참 응답 수 (막대용) */
  attendingResponses: number
  declined: number
  newResponses: number
  isOwner: boolean
  paid: boolean
  /** 결제했고 아직 전액 환불 가능(공유 전): 처음 공유할 때 확인 창 */
  shareGuard: boolean
}

type View = 'v' | 'h'
const KEY = 'dearday.dashView'

export default function DashboardList({ items }: { items: CardItem[] }) {
  const router = useRouter()
  const [view, setView] = useState<View>('v')
  // 여러 개 선택해서 지우기
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const ownItems = items.filter((i) => i.isOwner)
  const pickedItems = items.filter((i) => picked.has(i.id))
  const paidCount = pickedItems.filter((i) => i.paid).length

  function toggleSelect() {
    setSelecting((v) => !v)
    setPicked(new Set())
    setNotice(null)
  }
  function togglePick(id: string) {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  async function removePicked() {
    setBusy(true)
    const failed: CardItem[] = []
    for (const it of pickedItems) {
      try {
        await api(`/api/invitations/${it.id}`, { method: 'DELETE' })
      } catch {
        failed.push(it)
      }
    }
    setConfirm(false)
    setBusy(false)
    router.refresh()
    if (failed.length === 0) {
      setSelecting(false)
      setPicked(new Set())
      setNotice(null)
    } else {
      setPicked(new Set(failed.map((f) => f.id)))
      setNotice(
        `${pickedItems.length - failed.length}개를 지웠고, ${failed.length}개는 지우지 못해 남겨 두었어요: ${failed.map((f) => f.title).join(', ')}`,
      )
    }
  }

  // 저장된 보기 방식 적용(서버 렌더는 세로형). 저장소를 못 쓰면 세로형 그대로
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(KEY)
      if (v === 'h' || v === 'v') setView(v)
    } catch {
      // 무시
    }
  }, [])

  function pick(v: View) {
    setView(v)
    try {
      window.localStorage.setItem(KEY, v)
    } catch {
      // 무시
    }
  }

  return (
    <>
      <div className={styles.toolbar}>
        <span>초대장 {items.length}개</span>
        {ownItems.length > 0 ? (
          <button type="button" className={styles.selectBtn} data-testid="select-mode" onClick={toggleSelect}>
            {selecting ? '선택 끝내기' : '선택'}
          </button>
        ) : null}
        <div className={styles.toggle} role="group" aria-label="보기 방식">
          <button
            type="button"
            aria-pressed={view === 'v'}
            aria-label="세로형 보기"
            data-testid="view-v"
            onClick={() => pick('v')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="5" y="3.5" width="14" height="17" rx="2.2" />
              <path d="M5 11h14" />
            </svg>
          </button>
          <button
            type="button"
            aria-pressed={view === 'h'}
            aria-label="가로형 보기"
            data-testid="view-h"
            onClick={() => pick('h')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3.5" y="5" width="17" height="5" rx="1.6" />
              <rect x="3.5" y="14" width="17" height="5" rx="1.6" />
            </svg>
          </button>
        </div>
      </div>
      {notice ? (
        <p className={styles.pickNotice} role="status" data-testid="select-notice">
          {notice}
        </p>
      ) : null}
      <ul
        className={view === 'v' ? styles.listV : styles.listH}
        data-view={view}
        data-selecting={selecting || undefined}
      >
        {items.map((it) => (
          <li key={it.id} className={selecting ? styles.pickable : undefined} data-picked={picked.has(it.id) || undefined}>
            {view === 'v' ? <CardV it={it} /> : <CardH it={it} />}
            {selecting ? (
              it.isOwner ? (
                <button
                  type="button"
                  className={styles.pickBtn}
                  aria-pressed={picked.has(it.id)}
                  aria-label={`${it.title} 선택`}
                  onClick={() => togglePick(it.id)}
                >
                  <span className={styles.pickMark} aria-hidden="true">
                    {picked.has(it.id) ? '✓' : ''}
                  </span>
                </button>
              ) : (
                <span className={styles.pickOff}>함께 편집 중 · 지울 수 없어요</span>
              )
            ) : null}
          </li>
        ))}
      </ul>
      {selecting ? (
        <div className={styles.selectBar} role="region" aria-label="선택한 초대장" data-testid="select-bar">
          <span>{picked.size}개 선택</span>
          <button
            type="button"
            className={styles.selectAll}
            onClick={() => setPicked(new Set(picked.size === ownItems.length ? [] : ownItems.map((i) => i.id)))}
          >
            {picked.size === ownItems.length ? '전체 해제' : '전체 선택'}
          </button>
          <button
            type="button"
            className={styles.selectDelete}
            disabled={picked.size === 0 || busy}
            onClick={() => setConfirm(true)}
          >
            삭제
          </button>
        </div>
      ) : null}
      {confirm ? (
        <div className={styles.dialogBack} role="presentation">
          <div className={styles.dialog} role="alertdialog" aria-labelledby="bulk-del-title">
            <h2 id="bulk-del-title">{picked.size}개 초대장을 지울까요?</h2>
            <p>응답 · 방명록도 함께 지워지고, 지우면 되돌릴 수 없어요.</p>
            {paidCount > 0 ? (
              <p className={styles.dialogNote}>
                결제한 초대장 {paidCount}개가 있어요. 지우면 프리미엄도 함께 사라지고 되돌릴 수 없어요. 환불은 그로블에서 따로 신청해야 해요.
              </p>
            ) : null}
            <div className={styles.dialogActions}>
              <button type="button" disabled={busy} onClick={() => setConfirm(false)}>
                취소
              </button>
              <button type="button" data-danger disabled={busy} onClick={() => void removePicked()}>
                {busy ? '지우는 중…' : '삭제'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

function planText(p: CardItem['plan']) {
  return p === 'paid' ? '★ 프리미엄 · 결제' : p === 'perk' ? '프리미엄 · 무료 혜택' : p === 'refunded' ? '환불됨' : ''
}

/** 표지 사진이 없을 때: 큰 음각 날짜 숫자 */
/** 결혼 템플릿 표지를 카드 크기에 맞춰 줄여 보임 (위쪽 날짜 · 이름이 보이게 아래는 잘림) */
function TplFace({ it }: { it: CardItem }) {
  if (!it.tpl) return null
  return (
    <div className={styles.tplClip} aria-hidden="true">
      <div className={styles.tplFace}>
        <CoverTemplate template={it.tpl.template} text={it.tpl.text} thumb />
      </div>
    </div>
  )
}

function DateTile({ it, small }: { it: CardItem; small?: boolean }) {
  return (
    <div className={small ? styles.tileSmall : styles.tileBig} aria-hidden="true">
      {it.day ? (
        <>
          <b>{it.day}</b>
          <i>
            {it.monthShort}
            {!small && it.year ? ` · ${it.year}` : ''}
          </i>
        </>
      ) : (
        <>
          <span className={styles.tbdLine} />
          <i>TBD</i>
        </>
      )}
    </div>
  )
}

function ShareButton({ id, slug, title, guard }: { id: string; slug: string; title: string; guard: boolean }) {
  const [done, setDone] = useState(false)
  const g = useShareGuard(id, guard)
  async function share() {
    const url = `${window.location.origin}/i/${slug}`
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url })
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    if (await copyText(url)) {
      setDone(true)
      setTimeout(() => setDone(false), 1800)
    }
  }
  return (
    <>
      <button type="button" onClick={() => g.run(share)}>
        {done ? '링크 복사됨' : '공유'}
      </button>
      {g.dialog}
    </>
  )
}

function Menu({ it, inline }: { it: CardItem; inline?: boolean }) {
  return (
    <CardMenu
      id={it.id}
      slug={it.slug}
      title={it.title}
      dateLabel={it.dateLabel}
      eventType={it.eventType}
      published={it.published}
      isOwner={it.isOwner}
      paid={it.paid}
      shareGuard={it.shareGuard}
      inline={inline}
    />
  )
}

function CardV({ it }: { it: CardItem }) {
  const has = it.published || it.responses > 0
  const answered = it.attendingResponses + it.declined
  const pct = answered > 0 ? Math.round((it.attendingResponses / answered) * 100) : 0
  return (
    <article className={styles.v}>
      <Link href={`/edit/${it.id}`} className={styles.vLink}>
        <div className={styles.hero}>
          {it.cover ? (
            <img src={it.cover} alt="" loading="lazy" decoding="async" />
          ) : it.tpl ? (
            <TplFace it={it} />
          ) : (
            <DateTile it={it} />
          )}
          <span className={styles.fade} />
          {it.cover && it.day ? (
            <span className={styles.dateChip} aria-hidden="true">
              <b>{it.day}</b>
              <i>{it.monthShort}</i>
            </span>
          ) : null}
          <span
            className={styles.state}
            role="img"
            aria-label={it.published ? '발행됨' : '작성 중'}
            data-published={it.published}
          >
            {it.published ? 'PUBLISHED' : 'DRAFT'}
          </span>
          {it.kidsChip ? (
            <span className={styles.kidsChip} data-closed={it.kidsChip.closed} data-testid="kids-chip">
              {it.kidsChip.text}
            </span>
          ) : it.dday ? (
            <span className={styles.dday}>{it.dday}</span>
          ) : null}
        </div>
        <div className={styles.vBody}>
          <div className={styles.vTitle}>{it.title}</div>
          <div className={styles.meta}>
            {it.typeLabel}
            {it.dateLabel ? ` · ${it.dateLabel}` : ' · 날짜 미정'}
            {it.timeLabel ? ` · ${it.timeLabel}` : ''}
          </div>
          {it.plan ? (
            <span
              className={`${styles.plan} ${it.plan === 'paid' ? styles.planPaid : styles.planPerk}`}
              data-testid="plan-badge"
            >
              {it.plan === 'paid'
                ? '프리미엄 · 결제'
                : it.plan === 'perk' && it.eventType === 'kids'
                  ? '가족 초대 · 무료'
                  : planText(it.plan)}
            </span>
          ) : null}
        </div>
      </Link>
      <div className={styles.vFoot}>
        {has ? (
          <div className={styles.stats}>
            <span>
              <b>{it.attendees}</b>참석
            </span>
            <span className={styles.res}>응답 {it.responses}</span>
            {it.newResponses > 0 ? (
              <Link href={`/dashboard/${it.id}`} className={styles.newCount}>
                새 응답 {it.newResponses}
              </Link>
            ) : null}
          </div>
        ) : (
          <div className={styles.empty}>발행하면 참석 · 응답이 여기에 모여요</div>
        )}
        {has && answered > 0 ? (
          <div
            className={styles.bar}
            role="img"
            aria-label={`참석 ${it.attendingResponses}건, 불참 ${it.declined}건`}
          >
            <i style={{ width: `${pct}%` }} />
          </div>
        ) : null}
      </div>
      <Menu it={it} />
      {!it.isOwner ? <div className={styles.note}>함께 편집 중인 초대장</div> : null}
      <nav className={styles.bar3} aria-label="초대장 작업">
        <Link href={`/edit/${it.id}`}>편집</Link>
        <Link href={`/dashboard/${it.id}`}>응답 보기</Link>
        {it.published ? <ShareButton id={it.id} slug={it.slug} title={it.title} guard={it.shareGuard} /> : null}
      </nav>
    </article>
  )
}

function CardH({ it }: { it: CardItem }) {
  const has = it.published || it.responses > 0
  return (
    <article className={styles.h}>
      <Link href={`/edit/${it.id}`} className={styles.hLink}>
        <div className={styles.thumb}>
          {it.cover ? (
            <img src={it.cover} alt="" loading="lazy" decoding="async" />
          ) : it.tpl ? (
            <TplFace it={it} />
          ) : (
            <DateTile it={it} small />
          )}
          {it.newResponses > 0 ? (
            <span className={styles.dot} aria-label={`새 응답 ${it.newResponses}`}>
              {it.newResponses}
            </span>
          ) : null}
        </div>
        <div className={styles.hMid}>
          <div className={styles.hState}>
            <i data-published={it.published} aria-hidden="true" />
            {it.published ? '발행됨' : '작성 중'}
            {it.plan === 'paid' ? (
              <span className={styles.star} data-testid="plan-badge" aria-label="프리미엄 · 결제">
                ★
              </span>
            ) : null}
          </div>
          <div className={styles.hTitle}>{it.title}</div>
          <div className={styles.hMeta}>
            {it.typeLabel} · {it.shortDate ?? '날짜 미정'}
            {it.kidsChip ? (
              <span className={styles.ddayS} data-testid="kids-chip">
                {it.kidsChip.text}
              </span>
            ) : it.dday ? (
              <span className={styles.ddayS}>{it.dday}</span>
            ) : null}
          </div>
        </div>
        {has ? (
          <div className={styles.hStats}>
            <div>
              <b>{it.attendees}</b>
              <span>참석</span>
            </div>
            <div className={styles.dim}>
              <b>{it.responses}</b>
              <span>응답</span>
            </div>
          </div>
        ) : (
          <div className={styles.hWait}>발행 전</div>
        )}
      </Link>
      <Menu it={it} inline />
    </article>
  )
}
