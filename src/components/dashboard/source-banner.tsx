/**
 * Shown when a source could not be read. Names the source, says what that means
 * for what is on screen, and what to do. A page that quietly shows partial data
 * is worse than one that admits the gap.
 */
export function SourceBanner({ errors }: { errors: string[] }) {
  if (!errors.length) return null
  return (
    <div role="status" className="cabinet flex items-start gap-3 rounded-[4px] px-4 py-3">
      <span className="led mt-[6px]" data-on="warn" aria-hidden />
      <div className="min-w-0 space-y-1.5">
        <p className="text-[14px] font-medium text-text">
          {errors.length === 1 ? 'A source' : `${errors.length} sources`} could not be read, so some figures are not measured.
        </p>
        <ul className="space-y-1">
          {errors.map((e, i) => (
            // Two sources failing identically (four "metrics: TypeError: fetch
            // failed" lines is normal when the tunnel is down) would otherwise share
            // a key, which React treats as an error.
            <li key={`${i}-${e}`} className="truncate text-[13px] text-text-dim">{e}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}
