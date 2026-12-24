import { cn } from "@/lib/utils"

import "./waitlist.css"

const C = { lime: "#aced37", limeD: "#86c01f", paper: "#f3f6ec", skin: "#f3bf9b", nose: "#ee9a78", coat: "#4d7d1a", coatD: "#3c6313", boot: "#3a2412", red: "#d8402f", ink: "#0e1a01", steel: "#a9b89c" }

function Dumbbell({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x={-64} y={-10} width={128} height={20} rx={10} fill={C.steel} />
      {[-1, 1].map((s) => (
        <g key={s}>
          <rect x={s * 64 - 20} y={-50} width={40} height={100} rx={13} fill={C.lime} />
          <rect x={s * 94 - 12} y={-34} width={24} height={68} rx={9} fill={C.limeD} />
        </g>
      ))}
      <circle r={33} fill={C.red} />
    </g>
  )
}

/** Tomten från julreelen, som SVG. Curlar hantlar; `done` = hantlarna rakt upp. Dekoration (aria-hidden). */
export function Tomte({ done = false, className }: { done?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 580 710" aria-hidden className={cn("vl-svg", done && "vl-done", className)}>
      {/* Origo mellan fötterna. */}
      <g transform="translate(290 700)">
      {[-1, 1].map((s) => (
        <g key={s}>
          <path d={`M${s * 48} -110 L${s * 62} -44`} stroke={C.coatD} strokeWidth={58} strokeLinecap="round" />
          <rect x={s * 72 - 56} y={-46} width={112} height={46} rx={22} fill={C.boot} />
        </g>
      ))}
      <g className="vl-body">
        <path d="M-84 -310Q-158 -190 -148 -92Q0 -48 148 -92Q158 -190 84 -310Z" fill={C.coat} />
        <path d="M-146 -104Q0 -58 146 -104" fill="none" stroke={C.paper} strokeWidth={26} strokeLinecap="round" />
        <ellipse cy={-352} rx={104} ry={78} fill={C.skin} />
        <path d="M-112 -372C-150 -250 -96 -190 -62 -178Q-36 -146 0 -132Q36 -146 62 -178C96 -190 150 -250 112 -372Q66 -312 0 -318Q-66 -312 -112 -372Z" fill={C.paper} />
        <path d="M-34 -238Q-30 -210 -12 -190M42 -246Q40 -214 24 -196" fill="none" stroke="#d5dccb" strokeWidth={6} strokeLinecap="round" />
        {done && (
          <>
            <path d="M-34 -294A34 34 0 0 0 34 -294Z" fill={C.boot} />
            <ellipse cy={-270} rx={18} ry={10} fill={C.red} />
          </>
        )}
        {[-1, 1].map((s) => (
          <g key={s}>
            <ellipse cx={s * 40} cy={-314} rx={48} ry={20} transform={`rotate(${s * 16} ${s * 40} -314)`} fill="#fff" />
            <circle cx={s * 82} cy={-338} r={17} fill="rgb(226 96 72 / 0.45)" />
            {done ? (
              <path d={`M${s * 48 - 14} -354a14 14 0 0 1 28 0`} fill="none" stroke={C.ink} strokeWidth={8} strokeLinecap="round" />
            ) : (
              <>
                <ellipse cx={s * 48} cy={-360} rx={12.5} ry={14.5} fill={C.ink} />
                <circle cx={s * 48 + 4} cy={-363} r={4} fill="#fff" />
              </>
            )}
          </g>
        ))}
        <ellipse cy={-340} rx={36} ry={32} fill={C.nose} />
        <circle cx={-9} cy={-350} r={8} fill="rgb(255 255 255 / 0.55)" />
        <path d="M-118 -392C-90 -500 -60 -560 40 -655C66 -500 104 -480 118 -392Z" fill={C.lime} />
        <path d="M70 -452Q80 -500 56 -552" fill="none" stroke={C.limeD} strokeWidth={9} strokeLinecap="round" />
        {/* Coaviras märke (samma väg som BrandGlyph). */}
        <g transform="translate(0 -484) scale(4.8) translate(-12.1 -12)">
          <path d="M17.2 7.2A7 7 0 1 0 17.2 16.8" fill="none" stroke={C.ink} strokeWidth={2.8} strokeLinecap="round" />
          <circle cx={18.6} cy={12} r={2} fill={C.ink} />
        </g>
        <circle cx={40} cy={-655} r={35} fill={C.paper} />
        <rect x={-134} y={-424} width={268} height={56} rx={28} fill={C.paper} />
        {[-1, 1].map((s) => (
          <g key={s} className={s < 0 ? "vl-upperL" : "vl-upperR"}>
            <path d={`M${s * 104} -262L${s * 156} -196`} stroke={C.coat} strokeWidth={60} strokeLinecap="round" />
            <g className={s < 0 ? "vl-foreL" : "vl-foreR"}>
              <path d={`M${s * 156} -196L${s * 156} -130`} stroke={C.coat} strokeWidth={58} strokeLinecap="round" />
              <circle cx={s * 156} cy={-126} r={34} fill={C.paper} />
              <Dumbbell x={s * 156} y={-100} />
            </g>
          </g>
        ))}
      </g>
      </g>
    </svg>
  )
}
