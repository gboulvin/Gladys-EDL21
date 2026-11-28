// -----------------------------------------------------------------------------
// Tasmota read head running an SML script (Hichi, bitShake, home-made heads):
// the head decodes the SML itself and exposes the values it was told to read
// as named sensors. They are polled over HTTP with `Status 10`.
//
// The names come from the user's script, so they are matched by convention:
// the OBIS code (`1_8_0`, `16_7_0`...) or the usual labels of the Tasmota
// documentation examples (`Total_in`, `Total_out`, `Power_curr`, `Power_L1`,
// `Volt_p1`, `Amperage_p1`, `Meter_Number`...). docs/*.md lists them.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'tasmota-source' });

const REQUEST_TIMEOUT_MS = 8_000;

// First match wins: the specific names come before the generic ones.
const NAME_RULES = [
  [/(^|_)1_?8_?1($|_)|(in|import|bezug)_?t(arif)?_?1$/, 'import_t1_kwh'],
  [/(^|_)1_?8_?2($|_)|(in|import|bezug)_?t(arif)?_?2$/, 'import_t2_kwh'],
  [
    /(^|_)1_?8_?0($|_)|^(total|energy|e|zaehler|counter)_?(in|import|bezug|verbrauch)$|^(verbrauch|bezug|import|consumption)(_total)?$/,
    'import_kwh',
  ],
  [
    /(^|_)2_?8_?0($|_)|^(total|energy|e|zaehler|counter)_?(out|export|einspeisung|lieferung)$|^(einspeisung|lieferung|export|feed_?in)(_total)?$/,
    'export_kwh',
  ],
  [/(^|_)36_?7_?0($|_)|^(power|p|leistung)_?(l|p)?1$/, 'power_l1_w'],
  [/(^|_)56_?7_?0($|_)|^(power|p|leistung)_?(l|p)?2$/, 'power_l2_w'],
  [/(^|_)76_?7_?0($|_)|^(power|p|leistung)_?(l|p)?3$/, 'power_l3_w'],
  [/(^|_)32_?7_?0($|_)|^(volt|voltage|spannung|u)_?(l|p)?1$/, 'voltage_l1_v'],
  [/(^|_)52_?7_?0($|_)|^(volt|voltage|spannung|u)_?(l|p)?2$/, 'voltage_l2_v'],
  [/(^|_)72_?7_?0($|_)|^(volt|voltage|spannung|u)_?(l|p)?3$/, 'voltage_l3_v'],
  [/(^|_)31_?7_?0($|_)|^(current|amperage|strom|i|amp)_?(l|p)?1$/, 'current_l1_a'],
  [/(^|_)51_?7_?0($|_)|^(current|amperage|strom|i|amp)_?(l|p)?2$/, 'current_l2_a'],
  [/(^|_)71_?7_?0($|_)|^(current|amperage|strom|i|amp)_?(l|p)?3$/, 'current_l3_a'],
  [
    /(^|_)16_?7_?0($|_)|^(power|leistung|watt|p)(_?(cur+|current|act|actual|akt|aktuell|total|sum))?$/,
    'power_w',
  ],
];

const ID_RULE = /^(meter_?(id|number|nr|nummer)|server_?id|zaehler_?nr|id)$/;

function normalizeName(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Map the `StatusSNS` object of a Tasmota `Status 10` answer to readings.
 * @returns {{ serverId: string|null, manufacturer: null, serial: null,
 *   values: Record<string, number> }}
 */
export function mapTasmotaStatus(statusSns = {}) {
  const values = {};
  let serverId = null;
  for (const [group, sensors] of Object.entries(statusSns)) {
    if (group === 'Time' || !sensors || typeof sensors !== 'object') {
      continue;
    }
    for (const [name, raw] of Object.entries(sensors)) {
      const normalized = normalizeName(name);
      if (ID_RULE.test(normalized) && (typeof raw === 'string' || typeof raw === 'number')) {
        serverId = String(raw)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        continue;
      }
      const value = typeof raw === 'string' ? Number(raw) : raw;
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        continue;
      }
      const rule = NAME_RULES.find(([pattern]) => pattern.test(normalized));
      if (rule && values[rule[1]] === undefined) {
        values[rule[1]] = value;
      }
    }
  }
  return { serverId: serverId || null, manufacturer: null, serial: null, values };
}

/**
 * @param {object} endpoint - parsed endpoint (see parseEndpoints)
 * @param {object} handlers - `{ onReadings, onError }`
 * @param {object} options - `{ intervalMs, password, fetch }` (`fetch` is
 *   injectable for the tests)
 */
export function createTasmotaSource(endpoint, { onReadings, onError }, options = {}) {
  const doFetch = options.fetch ?? globalThis.fetch;
  const intervalMs = options.intervalMs ?? 10_000;
  let timer = null;
  let running = false;

  function url() {
    const params = new URLSearchParams({ cmnd: 'Status 10' });
    if (options.password) {
      params.set('user', 'admin');
      params.set('password', options.password);
    }
    return `http://${endpoint.host}:${endpoint.port}/cm?${params}`;
  }

  async function pollOnce() {
    try {
      const response = await doFetch(url(), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${endpoint.id}`);
      }
      const body = await response.json();
      const readings = mapTasmotaStatus(body?.StatusSNS);
      if (Object.keys(readings.values).length === 0) {
        throw new Error(`No known SML value in the answer of ${endpoint.id}`);
      }
      onReadings(readings);
    } catch (err) {
      // Never log the URL: it may carry the web password.
      logger.warn(`${endpoint.id}: ${err.message}`);
      onError(err);
    }
  }

  function loop() {
    timer = setTimeout(async () => {
      await pollOnce();
      if (running) {
        loop();
      }
    }, intervalMs);
  }

  return {
    async start() {
      if (running) {
        return;
      }
      running = true;
      await pollOnce();
      if (running) {
        loop();
      }
    },
    stop() {
      running = false;
      clearTimeout(timer);
      timer = null;
    },
    async reconnect() {
      await pollOnce();
    },
  };
}
