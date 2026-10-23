import { formatMoney } from '../lib/format'

/** Regular credit takes 70% of the track; the Madness Limit takes 30%. */
const REGULAR_SHARE = 70
const MADNESS_SHARE = 30

interface CreditLimitBarProps {
  cardName: string
  cardLimit: number
  availableCredit: number
  madnessLimit: number
  madnessUsed: number
  compact?: boolean
}

export function CreditLimitBar({
  cardName,
  cardLimit,
  availableCredit,
  madnessLimit,
  madnessUsed,
  compact = false,
}: CreditLimitBarProps) {
  const safeMadnessLimit = Math.max(0, madnessLimit)
  const safeMadnessUsed = Math.min(safeMadnessLimit, Math.max(0, madnessUsed))
  const madnessAvailable = Math.max(0, safeMadnessLimit - safeMadnessUsed)
  const creditAvailable = Math.max(0, availableCredit)
  const safeCardLimit = Math.max(0, cardLimit)
  const regularShare = safeMadnessLimit > 0 ? REGULAR_SHARE : 1
  const madnessAvailableShare = safeMadnessLimit > 0
    ? MADNESS_SHARE * (madnessAvailable / safeMadnessLimit)
    : 0
  const creditAvailableShare = safeCardLimit > 0
    ? regularShare * Math.min(1, Math.max(0, creditAvailable / safeCardLimit))
    : 0
  const usedShare = Math.max(0, (safeMadnessLimit > 0 ? MADNESS_SHARE : 0) + regularShare - madnessAvailableShare - creditAvailableShare)

  const label = safeMadnessLimit > 0
    ? `${cardName} limits. Madness limit is 30% of the bar. Available madness ${formatMoney(madnessAvailable)} of ${formatMoney(safeMadnessLimit)}. Regular limit is 70% of the bar. Available credit ${formatMoney(creditAvailable)} of ${formatMoney(safeCardLimit)}.`
    : `${cardName} limits. Available credit ${formatMoney(creditAvailable)} of ${formatMoney(safeCardLimit)}.`

  return (
    <div className={`cc-limits ${compact ? 'compact' : ''}`}>
      {!compact && <h5 className="cc-limits-title">Credit card limits</h5>}
      <div className="cc-limits-track" role="img" aria-label={label}>
        {madnessAvailableShare > 0 && (
          <span className="cc-limits-seg madness" style={{ flexGrow: madnessAvailableShare }} />
        )}
        {creditAvailableShare > 0 && (
          <span className="cc-limits-seg credit" style={{ flexGrow: creditAvailableShare }} />
        )}
        {usedShare > 0 && (
          <span className="cc-limits-seg used" style={{ flexGrow: usedShare }} />
        )}
      </div>
      <ul className="cc-limits-legend">
        {safeMadnessLimit > 0 && (
          <li>
            <span className="cc-limits-dot madness" aria-hidden="true" />
            <span className="cc-limits-copy">
              <span>Available madness limit</span>
              <strong>
                {formatMoney(madnessAvailable)} of {formatMoney(safeMadnessLimit)}
              </strong>
            </span>
          </li>
        )}
        <li>
          <span className="cc-limits-dot credit" aria-hidden="true" />
          <span className="cc-limits-copy">
            <span>Available credit limit</span>
            <strong>
              {formatMoney(creditAvailable)} of {formatMoney(cardLimit)}
            </strong>
          </span>
        </li>
      </ul>
    </div>
  )
}
