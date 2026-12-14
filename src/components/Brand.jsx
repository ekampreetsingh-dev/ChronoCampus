import { NavLink } from 'react-router-dom'
import { useState } from 'react'
import { useApp } from '../context/AppContext'

/** ChronoCampus mark: a clock face cut by the day/night meridian. */
export function Mark({ size = 34, className }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className={className}
      role="img"
      aria-label="ChronoCampus"
    >
      <defs>
        <linearGradient id="cc-mark" x1="0" y1="0" x2="1" y2="1">
          {/* The mark is the brand's neon: it has to hold up as a 16px favicon and
              as a 34px tile on a near-black rail, so it runs from a pale orange
              through the action colour rather than down into a brown. */}
          <stop offset="0%" stopColor="#ffb066" />
          <stop offset="52%" stopColor="#ff6a1a" />
          <stop offset="100%" stopColor="#e24a06" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill="url(#cc-mark)" />
      <rect width="40" height="40" rx="12" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="1" />
      <circle cx="20" cy="20" r="10.5" fill="none" stroke="rgba(255,255,255,.85)" strokeWidth="2" />
      <path d="M20 13.5V20l4.8 2.9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="20" cy="20" r="1.9" fill="#fff" />
    </svg>
  )
}

export default function Brand({ compact, to = '/', showWord = true, showProduct = true, stacked = false, className = '' }) {
  const { settings } = useApp()
  const [failedLogo, setFailedLogo] = useState('')
  const logoUrl = settings?.logo_url || ''
  const schoolName = settings?.school_name?.trim() || 'School'
  // A compact rail must never paint its wordmark: the 74px column squeezes the
  // text box to nothing while the glyphs overflow and land on the header.
  const word = showWord && !compact
  return (
    <NavLink
      to={to}
      className={`brand flex min-w-0 rounded-xl px-1 ${stacked ? 'flex-col items-center gap-2 text-center w-full' : 'items-center gap-2.5'} ${word ? 'overflow-hidden' : ''} ${className}`}
      aria-label={`${schoolName} home`}
    >
      {logoUrl && failedLogo !== logoUrl ? (
        <img
          src={logoUrl}
          alt=""
          width={compact ? 30 : 34}
          height={compact ? 30 : 34}
          className="shrink-0 rounded-xl object-contain bg-[color:var(--glass-1)] p-0.5"
          onError={() => setFailedLogo(logoUrl)}
        />
      ) : (
        <Mark size={compact ? 30 : 34} className="shrink-0" />
      )}
      {word ? (
        <span className={`min-w-0 ${stacked ? 'w-full' : 'overflow-hidden'}`}>
          <span className={`block display text-md font-extrabold tracking-tight t1 ${stacked ? 'brand-school-name' : 'leading-none truncate'}`} title={schoolName}>
            {schoolName}
          </span>
          {showProduct ? (
            <span className="block text-2xs t3 font-semibold tracking-[0.09em] uppercase mt-1 whitespace-nowrap">
              ChronoCampus
            </span>
          ) : null}
        </span>
      ) : null}
    </NavLink>
  )
}
