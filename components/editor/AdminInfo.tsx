'use client'

import { useState } from 'react'

import { api } from '../ui/api'
import styles from './Editor.module.scss'

type Info = { payment: string; reason: string; refund: string }

/** 편집기 맨 아래 작은 [관리자 정보] 토글(관리자만). 펼칠 때만 허브에 바로 물어 3줄을 보여 줌 */
export default function AdminInfo({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    const next = !open
    setOpen(next)
    if (!next) return
    setInfo(null)
    setError(null)
    try {
      setInfo(await api<Info>(`/api/invitations/${id}/admin-info`))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className={styles.adminBox}>
      <button type="button" className={styles.adminToggle} aria-expanded={open} onClick={toggle}>
        관리자 정보 {open ? '▴' : '▾'}
      </button>
      {open ? (
        <div className={styles.adminHub} data-testid="admin-hub">
          {info ? (
            <>
              <p>결제: {info.payment}</p>
              <p>프리미엄인 이유: {info.reason}</p>
              <p>환불: {info.refund}</p>
            </>
          ) : error ? (
            <p>{error}</p>
          ) : (
            <p>허브에 확인하는 중…</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
