// -----------------------------------------------------------------------------
// "Today" counters: the energy imported from and exported to the grid since
// local midnight, as the difference between the current indexes and the
// indexes of the first reading of the day (kept in the persistent store, so a
// restart does not reset them). On the day the integration starts, they count
// from the first reading.
// -----------------------------------------------------------------------------

/** Local calendar day, `YYYY-MM-DD` (the TZ of the container). */
export function localDay(timestamp) {
  const date = new Date(timestamp);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Record the first indexes of the day. Returns true when the baseline changed
 * (the store must be saved).
 */
export function updateBaseline(baselines, platformId, values, timestamp) {
  const day = localDay(timestamp);
  const current = baselines[platformId];
  const missing = (key) => values[key] !== undefined && current?.[key] === undefined;
  if (current?.day === day && !missing('import_kwh') && !missing('export_kwh')) {
    return false;
  }
  const next = current?.day === day ? { ...current } : { day };
  for (const key of ['import_kwh', 'export_kwh']) {
    if (values[key] !== undefined && next[key] === undefined) {
      next[key] = values[key];
    }
  }
  baselines[platformId] = next;
  return true;
}

const round3 = (value) => Math.round(value * 1000) / 1000;

/** `{ import_kwh, export_kwh }` since the baseline (null when unknown). */
export function todayTotals(baselines, platformId, values, timestamp) {
  const baseline = baselines[platformId];
  const result = { import_kwh: null, export_kwh: null };
  if (!baseline || baseline.day !== localDay(timestamp)) {
    return result;
  }
  for (const key of ['import_kwh', 'export_kwh']) {
    if (values[key] !== undefined && baseline[key] !== undefined) {
      result[key] = Math.max(0, round3(values[key] - baseline[key]));
    }
  }
  return result;
}
