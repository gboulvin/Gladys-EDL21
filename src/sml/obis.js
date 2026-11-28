// -----------------------------------------------------------------------------
// OBIS codes an EDL21 / eHZ meter publishes, and how they become readings.
//
// An EDL21 meter sends at least the imported energy index (1.8.0). The other
// values depend on the model and on whether the "extended data set" has been
// unlocked with the PIN of the metering operator (instantaneous power,
// phases...). Only the codes a meter actually sends become device features.
// -----------------------------------------------------------------------------

// `kind` drives the conversion: energy is published in kWh, power in W.
export const OBIS_MEASUREMENTS = {
  '1-0:1.8.0': { key: 'import_kwh', kind: 'energy' },
  '1-0:1.8.1': { key: 'import_t1_kwh', kind: 'energy' },
  '1-0:1.8.2': { key: 'import_t2_kwh', kind: 'energy' },
  '1-0:2.8.0': { key: 'export_kwh', kind: 'energy' },
  '1-0:16.7.0': { key: 'power_w', kind: 'power' },
  '1-0:36.7.0': { key: 'power_l1_w', kind: 'power' },
  '1-0:56.7.0': { key: 'power_l2_w', kind: 'power' },
  '1-0:76.7.0': { key: 'power_l3_w', kind: 'power' },
  '1-0:32.7.0': { key: 'voltage_l1_v', kind: 'voltage' },
  '1-0:52.7.0': { key: 'voltage_l2_v', kind: 'voltage' },
  '1-0:72.7.0': { key: 'voltage_l3_v', kind: 'voltage' },
  '1-0:31.7.0': { key: 'current_l1_a', kind: 'current' },
  '1-0:51.7.0': { key: 'current_l2_a', kind: 'current' },
  '1-0:71.7.0': { key: 'current_l3_a', kind: 'current' },
};

// Identification entries (octet strings).
const OBIS_SERVER_ID = '1-0:0.0.9';
const OBIS_SERIAL = '1-0:96.1.0';
const OBIS_MANUFACTURER = ['129-129:199.130.3', '1-0:96.50.1'];

const DECIMALS = { energy: 4, power: 1, voltage: 1, current: 2 };

/** `1-0:1.8.0*255` -> `1-0:1.8.0` (the billing period group is not needed). */
export function obisKey(obis) {
  return obis.split('*')[0];
}

function round(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function scaled(entry) {
  if (typeof entry.value !== 'number' || !Number.isFinite(entry.value)) {
    return null;
  }
  return entry.value * 10 ** (entry.scaler ?? 0);
}

function asText(value) {
  if (!Buffer.isBuffer(value)) {
    return null;
  }
  // Printable ASCII (a manufacturer code like "EMH"), hexadecimal otherwise.
  const ascii = value.toString('latin1');
  return /^[\x20-\x7e]+$/.test(ascii) ? ascii.trim() : value.toString('hex');
}

/**
 * Turn the decoded SML entries into normalized readings.
 * @param {{ serverId: string|null, entries: object[] }} decoded
 * @returns {{ serverId: string|null, manufacturer: string|null,
 *   serial: string|null, values: Record<string, number> }}
 */
export function toReadings({ serverId, entries }) {
  const values = {};
  let id = serverId;
  let serial = null;
  let manufacturer = null;
  for (const entry of entries) {
    const key = obisKey(entry.obis);
    if (key === OBIS_SERVER_ID && Buffer.isBuffer(entry.value)) {
      id = entry.value.toString('hex');
      continue;
    }
    if (key === OBIS_SERIAL) {
      serial = asText(entry.value);
      continue;
    }
    if (OBIS_MANUFACTURER.includes(key)) {
      manufacturer = asText(entry.value);
      continue;
    }
    const measurement = OBIS_MEASUREMENTS[key];
    if (!measurement) {
      continue;
    }
    let value = scaled(entry);
    if (value === null) {
      continue;
    }
    // SML energy indexes are in Wh (DLMS unit 30), Gladys stores kWh.
    if (measurement.kind === 'energy') {
      value /= 1000;
    }
    values[measurement.key] = round(value, DECIMALS[measurement.kind]);
  }
  return { serverId: id, manufacturer, serial, values };
}
