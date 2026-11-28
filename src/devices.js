// -----------------------------------------------------------------------------
// From a meter to a Gladys device.
//
// One device per physical meter, identified by the server id the meter sends
// in every SML file (stable for the meter's whole life, whatever read head or
// IP address reads it). Only the values the meter actually sends become
// features: a basic EDL21 meter only publishes its import index until the
// extended data set is unlocked with the PIN of the metering operator.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORIES,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
  DEVICE_TRANSPORTS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'meter';

// Republish an unchanged value every 15 minutes so it stays recently dated.
export const STATE_HEARTBEAT_MS = 15 * 60 * 1000;

const MAX_INDEX = 999_999_999;

const energyIndex = (name, category, type) => ({
  name,
  category,
  type,
  unit: UNITS.KILOWATT_HOUR,
  min: 0,
  max: MAX_INDEX,
});

// Order = order of the features in Gladys. Keys are part of the feature
// external ids: never rename one.
export const FEATURES = {
  import_kwh: energyIndex(
    'Grid import index',
    CATEGORIES.GRID_SENSOR,
    TYPES.GRID_SENSOR.INPUT_INDEX,
  ),
  export_kwh: energyIndex(
    'Grid export index',
    CATEGORIES.GRID_SENSOR,
    TYPES.GRID_SENSOR.OUTPUT_INDEX,
  ),
  import_t1_kwh: energyIndex(
    'Import index tariff 1',
    CATEGORIES.ENERGY_SENSOR,
    TYPES.ENERGY_SENSOR.INDEX,
  ),
  import_t2_kwh: energyIndex(
    'Import index tariff 2',
    CATEGORIES.ENERGY_SENSOR,
    TYPES.ENERGY_SENSOR.INDEX,
  ),
  // OBIS 16.7.0 is signed on bidirectional meters: import > 0, export < 0.
  power_w: {
    name: 'Grid power',
    category: CATEGORIES.GRID_SENSOR,
    type: TYPES.GRID_SENSOR.POWER,
    unit: UNITS.WATT,
    min: -50000,
    max: 50000,
  },
  ...Object.fromEntries(
    [1, 2, 3].flatMap((phase) => [
      [
        `power_l${phase}_w`,
        {
          name: `Power L${phase}`,
          category: CATEGORIES.ENERGY_SENSOR,
          type: TYPES.ENERGY_SENSOR.POWER,
          unit: UNITS.WATT,
          min: -20000,
          max: 20000,
        },
      ],
      [
        `voltage_l${phase}_v`,
        {
          name: `Voltage L${phase}`,
          category: CATEGORIES.ENERGY_SENSOR,
          type: TYPES.ENERGY_SENSOR.VOLTAGE,
          unit: UNITS.VOLT,
          min: 0,
          max: 400,
        },
      ],
      [
        `current_l${phase}_a`,
        {
          name: `Current L${phase}`,
          category: CATEGORIES.ENERGY_SENSOR,
          type: TYPES.ENERGY_SENSOR.CURRENT,
          unit: UNITS.AMPERE,
          min: 0,
          max: 100,
        },
      ],
    ]),
  ),
};

/** The external ids of a meter, from its platform id. */
export function meterIds(gladys, platformId) {
  return gladys.externalIds(DEVICE_TYPE, platformId);
}

/** Default device name: label, manufacturer and the end of the meter id. */
export function meterName(info) {
  if (info.label) {
    return info.label;
  }
  const suffix = (info.serial ?? info.platformId ?? '').slice(-8);
  return ['EDL21', info.manufacturer, suffix].filter(Boolean).join(' ');
}

/**
 * Discovery payload of one meter.
 * @param {object} gladys
 * @param {{ platformId: string, keys: string[], label?: string,
 *   manufacturer?: string, serial?: string }} info
 */
export function buildDevice(gladys, info) {
  const ids = meterIds(gladys, info.platformId);
  const keys = new Set(info.keys);
  return {
    name: meterName(info),
    external_id: ids.device,
    // Push device: the read head streams, Gladys has nothing to poll.
    should_poll: false,
    features: Object.entries(FEATURES)
      .filter(([key]) => keys.has(key))
      .map(([key, feature]) => ({
        ...feature,
        external_id: ids.feature(key),
        read_only: true,
        has_feedback: false,
        keep_history: true,
      })),
  };
}

/** States of the published features, for publishChangedStates. */
export function buildStates(gladys, platformId, values) {
  const ids = meterIds(gladys, platformId);
  return Object.entries(values)
    .filter(([key, value]) => FEATURES[key] && Number.isFinite(value))
    .map(([key, value]) => ({ device_feature_external_id: ids.feature(key), state: value }));
}

/** Transport badge: the read head answers on the LAN, or nothing answers. */
export function transportEntry(gladys, meter) {
  return {
    external_id: meterIds(gladys, meter.platformId).device,
    transport: meter.online === false ? DEVICE_TRANSPORTS.UNREACHABLE : DEVICE_TRANSPORTS.LOCAL,
  };
}
