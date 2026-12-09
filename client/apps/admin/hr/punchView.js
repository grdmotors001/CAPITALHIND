// How a day's punches are shown in the Punch In / Punch Out columns.
// A single punch made at/after this hour (IST) is treated as a punch OUT with no punch in.
export const SINGLE_PUNCH_OUT_FROM_HOUR = 12;

const istHour = (v) => {
  const h = Number(new Date(v).toLocaleString('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }));
  return Number.isNaN(h) ? null : h;
};

export function punchCells(x, fmt) {
  const n = Number(x.punch_count) || 0;
  if (x.single_punch) {
    const h = x.first_in ? istHour(x.first_in) : null;
    if (h !== null && h >= SINGLE_PUNCH_OUT_FROM_HOUR) {
      return { inCell: 'No Punch In', outCell: `${fmt(x.first_in)} (only Out)` };
    }
    return { inCell: fmt(x.first_in), outCell: '1 punch' };
  }
  return { inCell: fmt(x.first_in), outCell: fmt(x.last_out) + (n > 2 ? ` · ${n} punches` : '') };
}
