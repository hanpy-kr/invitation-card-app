'use client'

import { useEffect, useState } from 'react'

import type { RsvpConfig } from '@/shared/blocks'
import { KIDS_ETA_MAX, KIDS_ETA_OPTIONS, KIDS_NOTE_MAX } from '@/shared/kids'

import styles from '../common/guestForm.module.scss'
import Section from '../common/Section'
import { postJson, readLocal, removeLocal, writeLocal } from '../common/storage'
import type { BlockContext } from '../types'
import quick from './QuickRsvp.module.scss'

type Reply = 'yes' | 'late' | 'no'
type Saved = {
  editToken: string
  name: string
  attending: boolean
  partySize: number
  meal: boolean | null
  answers?: Record<string, string>
}

const REPLY_TEXT: Record<Reply, string> = { yes: '갈게요!', late: '조금 늦어요', no: '오늘은 어려워요' }

const replyOf = (s: Saved): Reply => (!s.attending ? 'no' : s.answers?.late === '1' ? 'late' : 'yes')

/**
 * 가족 초대 빠른 답장: [갈게요!] [조금 늦어요] [오늘은 어려워요].
 * 이름 · 인원 · 식사를 묻지 않고 받는 분 호칭으로 저장된다(서버가 이름을 정함). 같은 기기에서 다시 누르면 고쳐짐.
 */
export default function QuickRsvp({ config, ctx }: { config: RsvpConfig; ctx: BlockContext }) {
  const storageKey = `dearday:rsvp:${ctx.slug}`
  const who = config.recipient.trim() || '가족'
  const [saved, setSaved] = useState<Saved | null>(null)
  const [late, setLate] = useState(false)
  const [eta, setEta] = useState<string>('')
  const [custom, setCustom] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    if (ctx.preview) return
    setSaved(readLocal<Saved>(storageKey))
    // 카톡 카드의 [바로 답장하기] → ?go=rsvp: 답장 칸으로 스크롤
    if (new URLSearchParams(window.location.search).get('go') === 'rsvp') {
      const go = () => document.getElementById('rsvp')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      requestAnimationFrame(go)
      window.addEventListener('load', go, { once: true })
    }
  }, [storageKey, ctx.preview])

  async function send(reply: Reply) {
    if (ctx.preview) return setError('미리보기에서는 보낼 수 없어요.')
    const answers: Record<string, string> = {}
    if (reply === 'late') {
      answers.late = '1'
      if (eta.trim()) answers.eta = eta.trim()
      if (note.trim()) answers.note = note.trim()
    }
    const body = {
      name: who,
      attending: reply !== 'no',
      partySize: 1,
      meal: null,
      answers,
      editToken: saved?.editToken,
    }
    setBusy(true)
    setError('')
    try {
      const { editToken } = await postJson<{ editToken: string }>(`/api/i/${ctx.slug}/rsvp`, body)
      const next: Saved = {
        editToken,
        name: who,
        attending: body.attending,
        partySize: body.attending ? 1 : 0,
        meal: null,
        answers,
      }
      writeLocal(storageKey, next)
      setSaved(next)
      setEditing(false)
      setLate(false)
      window.dispatchEvent(new Event('dearday:rsvp-changed'))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!saved || !window.confirm('보낸 답장을 취소할까요?')) return
    setBusy(true)
    try {
      await postJson(`/api/i/${ctx.slug}/rsvp`, { editToken: saved.editToken }, 'DELETE')
      removeLocal(storageKey)
      setSaved(null)
      window.dispatchEvent(new Event('dearday:rsvp-changed'))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const showButtons = !saved || editing
  return (
    <Section eyebrow="R.S.V.P." title={config.title || '답장 보내기'} id={ctx.preview ? undefined : 'rsvp'}>
      {showButtons ? (
        <div className={quick.wrap} data-testid="quick-rsvp">
          <div className={quick.buttons}>
            <button type="button" className={quick.btn} data-reply="yes" disabled={busy} onClick={() => void send('yes')}>
              {REPLY_TEXT.yes}
            </button>
            <button
              type="button"
              className={quick.btn}
              data-reply="late"
              aria-pressed={late}
              disabled={busy}
              onClick={() => setLate((v) => !v)}
            >
              {REPLY_TEXT.late}
            </button>
            <button type="button" className={quick.btn} data-reply="no" disabled={busy} onClick={() => void send('no')}>
              {REPLY_TEXT.no}
            </button>
          </div>
          {late ? (
            <div className={quick.late} data-testid="quick-late">
              <div className={styles.label} role="group" aria-label="몇 시쯤 도착해요">
                몇 시쯤 도착해요?
                <div className={styles.choices} data-wrap>
                  {KIDS_ETA_OPTIONS.map((o) => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={!custom && eta === `${o} 뒤`}
                      onClick={() => {
                        setCustom(false)
                        setEta(`${o} 뒤`)
                      }}
                    >
                      {o} 뒤
                    </button>
                  ))}
                  <button type="button" aria-pressed={custom} onClick={() => { setCustom(true); setEta('') }}>
                    직접
                  </button>
                </div>
              </div>
              {custom ? (
                <input
                  className={styles.input}
                  value={eta}
                  maxLength={KIDS_ETA_MAX}
                  placeholder="예: 8시쯤"
                  aria-label="도착 예정 시각"
                  onChange={(e) => setEta(e.target.value)}
                />
              ) : null}
              <label className={styles.label}>
                <span>
                  한마디 <small className={styles.optional}>(선택)</small>
                </span>
                <input
                  className={styles.input}
                  value={note}
                  maxLength={KIDS_NOTE_MAX}
                  placeholder="먼저 먹고 있어요!"
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button type="button" className={styles.submit} disabled={busy} onClick={() => void send('late')}>
                {busy ? '보내는 중…' : '보내기'}
              </button>
            </div>
          ) : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {editing ? (
            <button type="button" className={styles.cancel} onClick={() => setEditing(false)}>
              닫기
            </button>
          ) : null}
        </div>
      ) : (
        <div className={styles.done} role="status" data-testid="quick-done">
          <strong>답장을 보냈어요.</strong>
          {REPLY_TEXT[replyOf(saved)]}
          {saved.answers?.eta ? ` · ${saved.answers.eta}` : ''}
          <br />
          <button type="button" onClick={() => setEditing(true)}>
            답장 고치기
          </button>
          <button type="button" onClick={cancel} disabled={busy}>
            답장 취소
          </button>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </Section>
  )
}
