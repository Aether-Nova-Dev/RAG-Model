/** The Aether Link symbol, the same drawing as in the web app. Its colors follow the theme. */
export default function AetherMark({size = 28, className = ''}: {size?: number; className?: string}) {
  return (
    <svg
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={`al-mark ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="al-mark__tile" width="512" height="512" rx="112" />
      <g transform="translate(76 76)" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path
          className="al-mark__outline"
          strokeWidth="24"
          d="M180 24 L42 292 Q36 306 52 306 H106 L180 161 L254 306 H308 Q324 306 318 292 L180 24Z"
        />
        <path className="al-mark__branch" strokeWidth="18" d="M180 161 V274 M180 210 L112 244 M180 210 L248 244" />
        <circle className="al-mark__apex" cx="180" cy="145" r="20" strokeWidth="14" />
        <circle className="al-mark__dot" cx="112" cy="244" r="15" />
        <circle className="al-mark__dot" cx="248" cy="244" r="15" />
        <circle className="al-mark__end" cx="180" cy="274" r="15" />
      </g>
    </svg>
  )
}
