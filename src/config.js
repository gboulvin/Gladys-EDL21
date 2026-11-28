// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys from the `config_schema` of
// `gladys-assistant-integration.json`. This module provides the defaults (they
// MUST match the manifest `default` values, see test/manifest.test.js),
// coerces the types a form may send as strings, and parses the list of read
// heads into endpoints.
// -----------------------------------------------------------------------------

export const DEFAULT_CONFIG = {
  // Read heads, comma or line separated (see parseEndpoints).
  meters: '',
  // Seconds between two publications of the readings to Gladys.
  publish_interval: 10,
  // Import power (W) above which the `consumption_threshold` trigger fires;
  // 0 disables it.
  high_power_threshold: 3000,
  // Seconds without a valid frame before a meter is considered offline.
  offline_timeout: 60,
  // Optional web password of a Tasmota read head (user `admin`).
  tasmota_password: '',
};

const NUMBER_BOUNDS = {
  publish_interval: [5, 300],
  high_power_threshold: [0, 100000],
  offline_timeout: [15, 900],
};

function toBoundedNumber(raw, key) {
  const value = Number(raw ?? DEFAULT_CONFIG[key]);
  if (!Number.isFinite(value)) {
    return DEFAULT_CONFIG[key];
  }
  const [min, max] = NUMBER_BOUNDS[key];
  return Math.min(max, Math.max(min, value));
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    meters: typeof raw.meters === 'string' ? raw.meters : DEFAULT_CONFIG.meters,
    publish_interval: toBoundedNumber(raw.publish_interval, 'publish_interval'),
    high_power_threshold: toBoundedNumber(raw.high_power_threshold, 'high_power_threshold'),
    offline_timeout: toBoundedNumber(raw.offline_timeout, 'offline_timeout'),
    tasmota_password: typeof raw.tasmota_password === 'string' ? raw.tasmota_password : '',
  };
}

// A hostname, an IPv4 address or a bracketed IPv6 address.
const HOST_PATTERN =
  /^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)$/;

function parsePort(text) {
  if (!/^\d{1,5}$/.test(text)) {
    return null;
  }
  const port = Number(text);
  return port >= 1 && port <= 65535 ? port : null;
}

/**
 * Parse one read head:
 *   - `192.168.1.50:8888` or `tcp://192.168.1.50:8888` -> raw SML over TCP
 *     (ser2net, Tasmota TCP bridge, Volkszähler / Hichi Wi-Fi read heads);
 *   - `http://192.168.1.60` -> Tasmota read head running an SML script.
 * An optional label goes before an `=` sign: `Garage=192.168.1.50:8888`.
 * @returns {{ id: string, type: 'tcp'|'tasmota', label: string|null,
 *   host: string, port: number }|null}
 */
export function parseEndpoint(text) {
  let entry = text.trim();
  let label = null;
  const equal = entry.indexOf('=');
  if (equal > 0) {
    label = entry.slice(0, equal).trim().slice(0, 40) || null;
    entry = entry.slice(equal + 1).trim();
  }
  const http = /^(?:https?|tasmota):\/\/([^/:]+|\[[^\]]+\])(?::(\d+))?\/?$/i.exec(entry);
  if (http) {
    const port = http[2] === undefined ? 80 : parsePort(http[2]);
    if (!HOST_PATTERN.test(http[1]) || port === null) {
      return null;
    }
    return { id: `tasmota://${http[1]}:${port}`, type: 'tasmota', label, host: http[1], port };
  }
  const tcp = /^(?:tcp:\/\/)?([^/]+|\[[^\]]+\]):(\d+)$/i.exec(entry);
  if (tcp) {
    const port = parsePort(tcp[2]);
    if (!HOST_PATTERN.test(tcp[1]) || port === null) {
      return null;
    }
    return { id: `tcp://${tcp[1]}:${port}`, type: 'tcp', label, host: tcp[1], port };
  }
  return null;
}

/**
 * Parse the `meters` config field (comma, semicolon or line separated).
 * @returns {{ endpoints: object[], invalid: string[] }}
 */
export function parseEndpoints(text = '') {
  const endpoints = [];
  const invalid = [];
  const seen = new Set();
  for (const part of text.split(/[\n,;]+/)) {
    if (!part.trim()) {
      continue;
    }
    const endpoint = parseEndpoint(part);
    if (!endpoint) {
      invalid.push(part.trim());
    } else if (!seen.has(endpoint.id)) {
      seen.add(endpoint.id);
      endpoints.push(endpoint);
    }
  }
  return { endpoints, invalid };
}
