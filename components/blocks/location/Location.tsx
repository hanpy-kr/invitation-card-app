import classNames from 'classnames/bind'

import type { LocationConfig } from '@/shared/blocks'
import { kakaoMapUrl, naverMapUrl, tmapUrl } from '@/shared/maps'

import { IconBus, IconCar, IconSubway } from '../common/icons'
import Section from '../common/Section'
import Text from '../common/Text'
import CopyButton from '../common/CopyButton'
import KakaoMap from './KakaoMap'
import styles from './Location.module.scss'

const cx = classNames.bind(styles)

export default function Location({
  config,
  kakaoJsKey,
  textOnly = false,
}: {
  config: LocationConfig
  kakaoJsKey: string
  /** 가족 초대: '우리 집' 같은 글자만. 주소 · 지도 · 길찾기 링크를 보여 주지 않는다 */
  textOnly?: boolean
}) {
  if (textOnly) {
    return config.placeName ? (
      <Section eyebrow="LOCATION" title={config.title} className={cx('container')}>
        <div className={cx('wrap-place')}>
          {config.time ? <div className={cx('txt-time')}>{config.time}</div> : null}
          <div className={cx('txt-name')}>{config.placeName}</div>
        </div>
      </Section>
    ) : null
  }
  if (!config.placeName && !config.address) return null
  const place = {
    name: config.placeName,
    address: config.address,
    lat: config.lat,
    lng: config.lng,
  }
  const tmap = tmapUrl(place)
  const ways = [
    { label: '지하철', text: config.subway, Icon: IconSubway },
    { label: '버스', text: config.bus, Icon: IconBus },
    { label: '주차 안내', text: config.parking, Icon: IconCar },
  ].filter((w) => w.text)

  return (
    <Section eyebrow="LOCATION" title={config.title} className={cx('container')}>
      <div className={cx('wrap-place')}>
        {config.time ? <div className={cx('txt-time')}>{config.time}</div> : null}
        {config.placeName ? <div className={cx('txt-name')}>{config.placeName}</div> : null}
        {config.detail ? <div className={cx('txt-detail')}>{config.detail}</div> : null}
        {config.address ? (
          <div className={cx('txt-address')}>
            {config.address}
            <CopyButton text={config.address} label="주소 복사" className={cx('btn-copy')} />
          </div>
        ) : null}
      </div>
      {kakaoJsKey && config.lat != null && config.lng != null ? (
        <KakaoMap appKey={kakaoJsKey} lat={config.lat} lng={config.lng} className={cx('map')} />
      ) : null}
      <div className={cx('wrap-links', { three: tmap })}>
        <a href={kakaoMapUrl(place)} target="_blank" rel="noopener noreferrer">
          카카오맵
        </a>
        <a href={naverMapUrl(place)} target="_blank" rel="noopener noreferrer">
          네이버지도
        </a>
        {tmap ? <a href={tmap}>티맵</a> : null}
      </div>
      {ways.length > 0 ? (
        <ul className={cx('list-ways')}>
          {ways.map((w) => (
            <li key={w.label}>
              <div className={cx('txt-label')}>
                <w.Icon className={cx('ico')} />
                {w.label}
              </div>
              <Text className={cx('txt-way')}>{w.text}</Text>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  )
}
