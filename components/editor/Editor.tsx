'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { BLOCK_LABELS, BLOCK_TYPES, parseBlockConfig, type BlockType } from '@/shared/blocks'
import { collectMediaRefs } from '@/shared/media'
import { SINGLE_BLOCK_TYPES, type EditorBlock, type InvitationMeta } from '@/shared/invitation'
import { withEventDefaults } from '@/shared/templates'

import { api } from '../ui/api'
import { EditorEnvProvider, type EditorEnv } from './context'
import styles from './Editor.module.scss'
import BlockForm from './forms/BlockForm'
import {
  IconBack,
  IconClose,
  IconDown,
  IconEye,
  IconEyeOff,
  IconGrip,
  IconHelp,
  IconUp,
} from './BlockIcons'
import { BasicsForm, StyleForm } from './MetaForm'
import AdminInfo from './AdminInfo'
import PaidWelcome from './PaidWelcome'
import Preview from './Preview'
import { lockedPremiumFeatures } from '@/shared/entitlements'
import { formatKoShort } from '@/shared/date'
import { GREETING_PRESETS } from '@/shared/greeting-presets'
import { KIDS_EDITOR_NOTICE, KIDS_EXPIRED_COPY, fillKidsTokens, kidsAuto } from '@/shared/kids'
import PublishPanel from './PublishPanel'
import { useAutosave, type SaveState } from './useAutosave'

export type EditorProps = {
  id: string
  slug: string
  status: 'draft' | 'published'
  meta: InvitationMeta
  blocks: EditorBlock[]
  mediaBaseUrl: string
  kakaoJsKey: string
  siteUrl: string
  uploadEnabled: boolean
  geoSearchEnabled: boolean
  /** 편집자는 초대장을 지울 수 없음 */
  isOwner: boolean
  /** 사진 한도 (shared/entitlements.ts) */
  photoLimit: number
  /** 이 초대장의 이용권이 주는 사진 수(무료 10) */
  planPhotoLimit: number
  /** 로그인 없이 만든 초대장 → 발행 대신 카카오 로그인 안내 */
  ownerAnonymous: boolean
  /** 결제 플랜에 따른 권한 (shared/entitlements.ts) */
  introEffects: boolean
  /** 결혼 표지 1안 · 3안을 발행할 수 있는 플랜(프리미엄)인지 */
  coverTemplates: boolean
  canHideMadeWith: boolean
  /** 프리미엄 안내 · 결제 버튼 (결제가 열려 있고 아직 프리미엄이 아닐 때만 값이 있음) */
  upsell: { price: number | null; openSale: boolean; event: boolean } | null
  /** 관리자 전용 확인 줄 */
  /** 관리자(소유자)에게만: 맨 아래 [관리자 정보] 토글 */
  showAdmin?: boolean
  /** 가족 초대(kids)만: 닫히는 시각 · 닫힘 여부. 닫히면 편집기는 보기만 */
  kids?: { expiresAt: string | null; expired: boolean } | null
  /** 결제한 초대장이면 환불 가능 여부 */
  paid: { refundable: boolean } | null
  /** 결제 직후(주소 paid=1) + 서버가 실제 프리미엄으로 확인했을 때만 true: 결제 완료 모달 */
  paidWelcome?: boolean
}

const SAVE_LABEL: Record<SaveState, string> = {
  saved: '저장됨',
  dirty: '수정 중',
  saving: '저장 중…',
  error: '저장 실패',
}

export default function Editor(props: EditorProps) {
  const router = useRouter()
  const [meta, setMeta] = useState(props.meta)
  const [blocks, setBlocks] = useState(props.blocks)
  const [status, setStatus] = useState(props.status)
  const [openId, setOpenId] = useState<string | null>(null)
  const [tab, setTab] = useState<'edit' | 'preview'>('edit')
  const [showPublish, setShowPublish] = useState(false)

  // 가족 초대: 인사말 블록의 받는 분 · 아이 이름이 바뀌면 표지 제목 · 답장 · 미션 제목 · 초대장 제목이 따라 바뀜
  // (주최자가 직접 고쳐 쓴 문구는 건드리지 않음 — 바뀌기 전 자동 문구와 같을 때만)
  const kidsLast = useRef<{ recipient: string; children: string[] } | null>(null)
  const kidsGreeting = blocks.find((b) => b.type === 'greeting')
  const kidsKey =
    meta.eventType === 'kids' && kidsGreeting?.type === 'greeting'
      ? JSON.stringify([kidsGreeting.config.recipient, kidsGreeting.config.children])
      : ''
  useEffect(() => {
    if (!kidsKey || props.kids?.expired) return
    const [recipient, children] = JSON.parse(kidsKey) as [string, string[]]
    const prev = kidsLast.current
    kidsLast.current = { recipient, children }
    if (!prev) return
    const a = kidsAuto(prev.recipient, prev.children)
    const n = kidsAuto(recipient, children)
    setMeta((m) => (m.title === a.metaTitle ? { ...m, title: n.metaTitle } : m))
    setBlocks((list) =>
      list.map((b) => {
        if (b.type === 'cover')
          return {
            ...b,
            config: {
              ...b.config,
              title: b.config.title === a.coverTitle ? n.coverTitle : b.config.title,
              subtitle: b.config.subtitle === a.coverSubtitle ? n.coverSubtitle : b.config.subtitle,
            },
          } as EditorBlock
        if (b.type === 'rsvp') return { ...b, config: { ...b.config, recipient } } as EditorBlock
        if (b.type === 'notice')
          return {
            ...b,
            config: { ...b.config, title: b.config.title === a.noticeTitle ? n.noticeTitle : b.config.title },
          } as EditorBlock
        if (b.type === 'greeting') {
          const same = GREETING_PRESETS.kids.some(
            (t) => b.config.message === fillKidsTokens(t, prev.recipient, prev.children),
          )
          if (!same) return b
          const idx = GREETING_PRESETS.kids.findIndex(
            (t) => b.config.message === fillKidsTokens(t, prev.recipient, prev.children),
          )
          return { ...b, config: { ...b.config, message: fillKidsTokens(GREETING_PRESETS.kids[idx], recipient, children) } } as EditorBlock
        }
        return b
      }),
    )
  }, [kidsKey, props.kids?.expired])

  const doc = useMemo(() => ({ meta, blocks }), [meta, blocks])
  const save = useAutosave(`/api/invitations/${props.id}`, doc)

  const env: EditorEnv = useMemo(
    () => ({
      invitationId: props.id,
      mediaBaseUrl: props.mediaBaseUrl,
      kakaoJsKey: props.kakaoJsKey,
      uploadEnabled: props.uploadEnabled,
      geoSearchEnabled: props.geoSearchEnabled,
      photoLimit: props.photoLimit,
      planPhotoLimit: props.planPhotoLimit,
      introEffects: props.introEffects,
      coverTemplates: props.coverTemplates,
      photoCount: new Set(
        [...collectMediaRefs(blocks), ...(meta.share.image ? [meta.share.image] : [])].map(
          (r) => r.id,
        ),
      ).size,
    }),
    [props, blocks, meta.share.image],
  )

  const updateBlock = useCallback(
    (id: string) => (fn: (c: EditorBlock['config']) => EditorBlock['config']) =>
      setBlocks((list) =>
        list.map((b) => (b.id === id ? ({ ...b, config: fn(b.config) } as EditorBlock) : b)),
      ),
    [],
  )

  const move = (idx: number, dir: -1 | 1) =>
    setBlocks((list) => {
      const target = idx + dir
      if (target < 0 || target >= list.length) return list
      const next = [...list]
      ;[next[idx], next[target]] = [next[target], next[idx]]
      return next
    })

  const toggleVisible = (id: string) =>
    setBlocks((list) => list.map((b) => (b.id === id ? { ...b, visible: !b.visible } : b)))

  const remove = (block: EditorBlock) => {
    if (!window.confirm(`'${BLOCK_LABELS[block.type]}' 블록을 지울까요?`)) return
    setBlocks((list) => list.filter((b) => b.id !== block.id))
  }

  const add = (type: BlockType) => {
    const block = {
      id: crypto.randomUUID(),
      type,
      visible: true,
      config: parseBlockConfig(type, withEventDefaults(meta.eventType, type, {})),
    } as EditorBlock
    setBlocks((list) => [...list, block])
    setOpenId(block.id)
  }

  const coverBlock = blocks.find((b) => b.type === 'cover')
  // 이용권에 없는 프리미엄 기능을 켜 둔 상태: 편집 · 미리보기는 누구나 되고, 발행할 때만 결제 (shared/entitlements.ts)
  const locked = useMemo(
    () =>
      lockedPremiumFeatures(
        { blocks, hideMadeWith: meta.share.hideMadeWith, shareImageId: meta.share.image?.id },
        {
          photoLimit: props.planPhotoLimit,
          canHideMadeWith: props.canHideMadeWith,
          introEffects: props.introEffects,
          coverTemplates: props.coverTemplates,
        },
      ),
    [blocks, meta.share, props.planPhotoLimit, props.canHideMadeWith, props.introEffects, props.coverTemplates],
  )
  const existing = new Set(blocks.map((b) => b.type))
  const addable = BLOCK_TYPES.filter((t) => !(SINGLE_BLOCK_TYPES.includes(t) && existing.has(t)))

  const [confirmDelete, setConfirmDelete] = useState(false)

  function askRemove() {
    // 결제한 초대장은 환불 안내가 들어간 확인창, 아니면 기본 확인창
    if (props.paid) setConfirmDelete(true)
    else if (
      window.confirm('초대장을 지울까요? 받은 응답과 사진도 함께 지워지고 되돌릴 수 없어요.')
    )
      void removeInvitation()
  }

  async function removeInvitation() {
    try {
      await api(`/api/invitations/${props.id}`, { method: 'DELETE' })
      router.replace('/dashboard')
    } catch (err) {
      window.alert((err as Error).message)
    }
  }

  return (
    <EditorEnvProvider value={env}>
      <div className={styles.root}>
        <header className={styles.topbar}>
          <Link href="/dashboard" className={styles.back} aria-label="내 초대장으로">
            <IconBack />
          </Link>
          <div className={styles.topTitle}>
            <strong>{meta.title || '제목 없음'}</strong>
          </div>
          <span className={styles.saveState} data-state={save.state} role="status">
            {SAVE_LABEL[save.state]}
            {save.state === 'error' ? (
              <button type="button" onClick={() => void save.flush()}>
                다시 시도
              </button>
            ) : null}
          </span>
          <Link href="/help" className={styles.helpLink} target="_blank" aria-label="도움말">
            <IconHelp />
          </Link>
          {props.kids?.expired ? null : (
            <button type="button" className={styles.publishBtn} onClick={() => setShowPublish(true)}>
              {status === 'published' ? '공유하기' : '발행하기'}
            </button>
          )}
        </header>
        {props.kids ? (
          <p
            className={styles.premiumNotice}
            data-testid={props.kids.expired ? 'kids-expired-notice' : 'kids-notice'}
            role="status"
          >
            {props.kids.expired
              ? `${KIDS_EXPIRED_COPY}. 이제 보기만 할 수 있어요. 응답은 대시보드에서 계속 볼 수 있어요.`
              : KIDS_EDITOR_NOTICE}
            {props.kids.expiresAt && !props.kids.expired
              ? ` (닫히는 시각: ${formatKoShort(props.kids.expiresAt)})`
              : ''}
          </p>
        ) : null}
        {status === 'published' && locked.length > 0 ? (
          <p className={styles.premiumNotice} data-testid="published-premium-notice" role="status">
            프리미엄 기능({locked.map((f) => f.label).join(' · ')})을 켰어요. 저장은 되지만 하객 화면에는
            결제하기 전까지 반영되지 않아요.
            {props.upsell ? <a href={`/pay/${props.id}`}> 프리미엄 결제하기</a> : null}
          </p>
        ) : null}
        {save.state === 'error' && save.error ? (
          <p className={styles.saveError}>{save.error}</p>
        ) : null}

        <nav className={styles.tabs} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'edit'}
            onClick={() => setTab('edit')}
          >
            편집
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preview'}
            onClick={() => {
              setTab('preview')
              window.scrollTo(0, 0)
            }}
          >
            미리보기
          </button>
        </nav>

        <div className={styles.layout} inert={props.kids?.expired ? true : undefined}>
          <div className={styles.editPane} data-active={tab === 'edit'}>
            <section className={styles.group} data-en="BASICS" aria-label="기본 정보">
              <h2 className={styles.groupTitle}>기본 정보</h2>
              <BasicsForm meta={meta} onChange={setMeta} />
            </section>

            <section className={styles.group} data-en="STYLE" aria-label="꾸미기">
              <h2 className={styles.groupTitle}>꾸미기</h2>
              {coverBlock ? (
                <div className={styles.coverBox}>
                  <BlockForm
                    block={coverBlock}
                    update={updateBlock(coverBlock.id)}
                    eventType={meta.eventType}
                    eventAt={meta.eventAt}
                  />
                </div>
              ) : null}
              <StyleForm meta={meta} onChange={setMeta} />
              <label className={styles.checkRow} data-testid="made-with-toggle">
                <input
                  type="checkbox"
                  checked={meta.share.hideMadeWith}
                  onChange={(e) =>
                    setMeta((m) => ({ ...m, share: { ...m.share, hideMadeWith: e.target.checked } }))
                  }
                />
                <span>
                  하단 &lsquo;dearday로 만들었어요&rsquo; 문구 숨기기
                  {!props.canHideMadeWith ? <em className={styles.premiumTag}>프리미엄 기능</em> : null}
                </span>
              </label>
            </section>

            <section className={styles.group} data-en="BLOCKS" aria-label="블록">
              <h2 className={styles.groupTitle}>블록</h2>
              <p className={styles.sectionHint}>
                순서대로 초대장에 보여요. 눌러서 내용을 고치세요.
              </p>
              <ol className={styles.blockList}>
                {blocks.map((block, idx) => {
                  if (block.type === 'cover') return null
                  const open = openId === block.id
                  return (
                    <li key={block.id} className={styles.blockCard} data-hidden={!block.visible}>
                      <div className={styles.blockHead}>
                        <span className={styles.grip} aria-hidden="true">
                          <IconGrip />
                        </span>
                        <button
                          type="button"
                          className={styles.blockName}
                          aria-expanded={open}
                          onClick={() => setOpenId(open ? null : block.id)}
                        >
                          <span>{BLOCK_LABELS[block.type]}</span>
                          {block.type === 'location' &&
                          block.config.title &&
                          block.config.title !== BLOCK_LABELS.location ? (
                            // 1차 · 2차 구분용. 접근성 이름은 블록 종류로 유지
                            <small aria-hidden className={styles.blockSub}>
                              {block.config.title}
                            </small>
                          ) : null}
                          {!block.visible ? <em>숨김</em> : null}
                        </button>
                        <div className={styles.blockTools}>
                          <button
                            type="button"
                            aria-label="위로"
                            disabled={idx === 0 || blocks[idx - 1]?.type === 'cover'}
                            onClick={() => move(idx, -1)}
                          >
                            <IconUp />
                          </button>
                          <button
                            type="button"
                            aria-label="아래로"
                            disabled={idx === blocks.length - 1}
                            onClick={() => move(idx, 1)}
                          >
                            <IconDown />
                          </button>
                          <button
                            type="button"
                            aria-label={block.visible ? '숨기기' : '보이기'}
                            aria-pressed={!block.visible}
                            onClick={() => toggleVisible(block.id)}
                          >
                            {block.visible ? <IconEye /> : <IconEyeOff />}
                          </button>
                          <button type="button" aria-label="지우기" onClick={() => remove(block)}>
                            <IconClose />
                          </button>
                        </div>
                      </div>
                      {open ? (
                        <div className={styles.blockBody}>
                          <BlockForm
                            block={block}
                            update={updateBlock(block.id)}
                            eventType={meta.eventType}
                            eventAt={meta.eventAt}
                          />
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ol>

              {addable.length > 0 ? (
                <div className={styles.addBox}>
                  <span>블록 추가</span>
                  <div>
                    {addable.map((t) => (
                      <button key={t} type="button" onClick={() => add(t)}>
                        <i>+</i> {BLOCK_LABELS[t]}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>

            {props.showAdmin ? <AdminInfo id={props.id} /> : null}
            {props.isOwner ? (
              <div className={styles.danger}>
                <button type="button" onClick={askRemove}>
                  초대장 지우기
                </button>
              </div>
            ) : null}
            {confirmDelete && props.paid ? (
              <div className={styles.dialogBack} role="presentation">
                <div className={styles.dialog} role="alertdialog" aria-labelledby="del-title">
                  <h2 id="del-title">결제한 초대장을 지울까요?</h2>
                  <p>받은 응답과 사진도 함께 지워지고, 프리미엄도 함께 사라져 되돌릴 수 없어요.</p>
                  {props.paid.refundable ? (
                    <p className={styles.refundHint}>
                      결제 후 7일 안이고 아직 공유 전이면 먼저 환불할 수 있어요.{' '}
                      <Link href="/dashboard#orders">환불하기</Link>
                    </p>
                  ) : (
                    <p className={styles.refundHint}>
                      지금은 환불 조건(결제 후 7일 이내 · 공유 전)이 아니라서, 지우면 결제 금액은
                      돌려받지 못해요.
                    </p>
                  )}
                  <div className={styles.dialogActions}>
                    <button type="button" onClick={() => setConfirmDelete(false)}>
                      취소
                    </button>
                    <button type="button" data-danger onClick={() => void removeInvitation()}>
                      그래도 지우기
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <aside
            className={styles.previewPane}
            data-active={tab === 'preview'}
            aria-label="미리보기"
          >
            <div className={styles.phone}>
              <Preview
                meta={meta}
                blocks={blocks}
                slug={props.slug}
                mediaBaseUrl={props.mediaBaseUrl}
                kakaoJsKey={props.kakaoJsKey}
                published={status === 'published'}
                locked={locked}
                payHref={props.upsell ? `/pay/${props.id}` : null}
                onCheck={status === 'published' ? undefined : () => setShowPublish(true)}
              />
            </div>
          </aside>
        </div>

        {showPublish ? (
          <PublishPanel
            id={props.id}
            slug={props.slug}
            status={status}
            meta={meta}
            blocks={blocks}
            siteUrl={props.siteUrl}
            mediaBaseUrl={props.mediaBaseUrl}
            kakaoJsKey={props.kakaoJsKey}
            flush={save.flush}
            onStatus={setStatus}
            anonymous={props.ownerAnonymous}
            onShare={(fn) => setMeta((m) => ({ ...m, share: fn(m.share) }))}
            canHideMadeWith={props.canHideMadeWith}
            upsell={props.upsell}
            shareGuard={Boolean(props.paid?.refundable)}
            locked={locked}
            onClose={() => setShowPublish(false)}
          />
        ) : null}
        {props.paidWelcome ? (
          <PaidWelcome photoLimit={props.photoLimit} wedding={meta.eventType === 'wedding'} />
        ) : null}
      </div>
    </EditorEnvProvider>
  )
}
