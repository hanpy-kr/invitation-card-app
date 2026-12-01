import Link from 'next/link'

import { KIDS_EXPIRED_COPY } from '@/shared/kids'

import styles from './Expired.module.scss'

/**
 * 닫힌 가족 초대 화면. 아이 이름 · 그림 · 문구는 서버에서 이미 지워져 이 화면에 오지 않는다
 * (lib/invitations.ts가 expired일 때 빈 객체를 돌려줌).
 */
export default function Expired() {
  return (
    <main className={styles.wrap} data-testid="kids-expired">
      <p className={styles.eyebrow}>CLOSED</p>
      <h1 className={styles.title}>{KIDS_EXPIRED_COPY}</h1>
      <p className={styles.desc}>가족 초대는 발행하고 3일 동안만 열려 있어요.</p>
      <Link href="/new?type=kids" className={styles.cta}>
        우리 가족 초대장 만들기
      </Link>
    </main>
  )
}
