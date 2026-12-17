// Punch In / Punch Out cell ka text.
//  - A single punch after 2 pm (14:00 IST)         => treated as Punch Out (Punch In was forgotten)
//  - Akela punch subah ka ho                       => Punch In, Out baaki ("1 punch")
//  - 3 or more punches                             => shown as "N punches" with the Punch Out
export const SINGLE_PUNCH_OUT_FROM_HOUR = 14;

function istHour(v) {
  const d = new Date(v);
  if (isNaN(d)) return null;
  return Number(d.toLocaleString('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }));
}

// fmt = that component own timeIST function
export function punchCells(x, fmt) {
  const n = Number(x.punch_count) || 0;
  if (x.single_punch) {
    const h = istHour(x.first_in);
    if (h !== null && h >= SINGLE_PUNCH_OUT_FROM_HOUR) {
      return {
        inCell: <span className="muted">No Punch In</span>,
        outCell: <>{fmt(x.first_in)} <span className="muted">(Out only)</span></>,
      };
    }
    return { inCell: fmt(x.first_in), outCell: <span className="muted">1 punch</span> };
  }
  return {
    inCell: fmt(x.first_in),
    outCell: <>{fmt(x.last_out)}{n > 2 ? <span className="muted"> · {n} punches</span> : null}</>,
  };
}
