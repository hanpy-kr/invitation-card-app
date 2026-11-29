'use client'

import classNames from 'classnames/bind'
import { useCallback, useEffect, useState } from 'react'

import type { GuestbookConfig } from '@/shared/blocks'
import { formatMonthDayKo } from '@/shared/date'
import { checkGuestbook, type GuestbookEntryView } from '@/shared/guest-rules'

import formStyles from '../common/guestForm.module.scss'
import Section from '../common/Section'
import { postJson } from '../common/storage'
import Text from '../common/Text'
import { useNearViewport } from '../common/useNearViewport'
import type { BlockContext } from '../types'
import styles from './Guestbook.module.scss'

const cx = classNames.bind(styles)

// 미리보기 예시 글. 날짜는 그릴 때 정함(파일이 로드된 날로 굳으면 자정을 넘긴 서버에서 하이드레이션이 어긋남)
const sampleEntries = (): GuestbookEntryView[] => [
  {
    id: 'sample',
    name: '하객',
    message: '하객이 남긴 글이 여기에 보여요.',
    createdAt: new Date().toISOString(),
  },
]

export default function Guestbook({ config, ctx }: { config: GuestbookConfig; ctx: BlockContext }) {
  const base = `/api/i/${ctx.slug}/guestbook`
  const [entries, setEntries] = useState<GuestbookEntryView[]>(() => (ctx.preview ? sampleEntries() : []))
  const [next, setNext] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', password: '', message: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<{ id: string; password: string; error: string } | null>(
    null,
  )
  // 글마다 '⋯' 메뉴(지우기 하나) — 열려 있는 글 id
  const [menuId, setMenuId] = useState<string | null>(null)
  useEffect(() => {
    if (!menuId) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return
      if (e instanceof PointerEvent && (e.target as Element | null)?.closest('[data-gb-menu]')) return
      setMenuId(null)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [menuId])
  // 목록은 방명록이 화면에 300px 안으로 가까워질 때 불러온다 (첫 화면 요청에서 제외)
  const [listRef, near] = useNearViewport<HTMLDivElement>('300px')

  const load = useCallback(
    async (before?: string) => {
      const res = await fetch(before ? `${base}?before=${encodeURIComponent(before)}` : base)
      if (!res.ok) return
      const data = (await res.json()) as { entries: GuestbookEntryView[]; next: string | null }
      setEntries((list) => (before ? [...list, ...data.entries] : data.entries))
      setNext(data.next)
    },
    [base],
  )

  useEffect(() => {
    if (!ctx.preview && near) void load()
  }, [ctx.preview, near, load])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const invalid = checkGuestbook(form)
    if (invalid) return setError(invalid)
    if (ctx.preview) return setError('미리보기에서는 남길 수 없어요.')
    setBusy(true)
    setError('')
    try {
      const entry = await postJson<GuestbookEntryView>(base, {
        name: form.name.trim(),
        message: form.message.trim(),
        password: form.password,
      })
      setEntries((list) => [entry, ...list])
      setForm({ name: '', password: '', message: '' })
      setOpen(false)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(e: React.FormEvent) {
    e.preventDefault()
    if (!deleting) return
    try {
      await postJson(`${base}/${deleting.id}`, { password: deleting.password })
      setEntries((list) => list.filter((x) => x.id !== deleting.id))
      setDeleting(null)
    } catch (err) {
      setDeleting({ ...deleting, error: (err as Error).message })
    }
  }

  return (
    <Section eyebrow="GUESTBOOK" title={config.title}>
      {config.message ? <Text className={formStyles.intro}>{config.message}</Text> : null}

      {open ? (
        <form className={formStyles.form} onSubmit={submit} noValidate>
          <div className={formStyles.row}>
            <label className={formStyles.label}>
              이름
              <input
                className={formStyles.input}
                value={form.name}
                maxLength={20}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className={formStyles.label}>
              비밀번호
              <input
                className={formStyles.input}
                type="password"
                value={form.password}
                maxLength={20}
                autoComplete="new-password"
                placeholder="지울 때 필요해요"
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </label>
          </div>
          <label className={formStyles.label}>
            메시지
            <textarea
              className={formStyles.textarea}
              value={form.message}
              maxLength={300}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
            />
            <small className={formStyles.counter}>{form.message.length} / 300</small>
          </label>
          {error ? (
            <p className={formStyles.error} role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className={formStyles.submit} disabled={busy}>
            {busy ? '남기는 중…' : '남기기'}
          </button>
          <p className={formStyles.note}>
            남긴 글은 이 초대장을 보는 모든 사람에게 보여요.{' '}
            <a href="/privacy" target="_blank" rel="noopener noreferrer">
              개인정보처리방침
            </a>
          </p>
          <button type="button" className={formStyles.cancel} onClick={() => setOpen(false)}>
            닫기
          </button>
        </form>
      ) : (
        <button type="button" className={`${formStyles.open} ${formStyles.ghost}`}
          onClick={() => setOpen(true)}>
          축하 글 남기기
        </button>
      )}

      <div ref={listRef} style={{ minHeight: 1 }} aria-hidden />
      {entries.length > 0 ? (
        <ul className={cx('list')}>
          {entries.map((entry) => (
            <li key={entry.id}>
              <div className={cx('head')}>
                <strong>{entry.name}</strong>
                <time dateTime={entry.createdAt}>{formatMonthDayKo(entry.createdAt)}</time>
                {!ctx.preview ? (
                  <div className={cx('menu')} data-gb-menu>
                    <button
                      type="button"
                      className={cx('more-btn')}
                      aria-label={`${entry.name}님 글 더보기`}
                      aria-haspopup="menu"
                      aria-expanded={menuId === entry.id}
                      onClick={() => setMenuId(menuId === entry.id ? null : entry.id)}
                    >
                      ⋯
                    </button>
                    {menuId === entry.id ? (
                      <div className={cx('pop')} role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuId(null)
                            setDeleting({ id: entry.id, password: '', error: '' })
                          }}
                        >
                          지우기
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <p className={cx('msg')}>{entry.message}</p>
              {deleting?.id === entry.id ? (
                <>
                  <form className={cx('del')} onSubmit={remove}>
                    <input
                      type="password"
                      value={deleting.password}
                      maxLength={20}
                      placeholder="남길 때 쓴 비밀번호"
                      aria-label="비밀번호"
                      onChange={(e) =>
                        setDeleting({ ...deleting, password: e.target.value, error: '' })
                      }
                    />
                    <button type="submit">지우기</button>
                  </form>
                  {deleting.error ? <p className={cx('delError')}>{deleting.error}</p> : null}
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {next ? (
        <button type="button" className={cx('more')} onClick={() => void load(next)}>
          더 보기
        </button>
      ) : null}
    </Section>
  )
}
