// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, Gladys 5.1+).
//
// An EDL21 meter is a measuring instrument: nothing on it can be switched. The
// operations a scene can run are therefore about reading it and keeping its
// read head connected:
//   - read_meter       one meter's current values, as outputs for the
//                      following actions ({{<column>.<row>.power}}...);
//   - read_all_meters  the sum over every configured meter;
//   - reconnect_meter  re-open the session of a meter's read head.
//
// `fields` arrive RESOLVED (a `"source": "devices"` field is the chosen device
// external_id). Outputs are scalars and limited to the declared keys. A meter
// that does not answer is an output (`online: false`), not a failure: a scene
// action is never a condition, the scene author gates on the output.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

// Wait at most this long for a fresh reading after a reconnection.
const RECONNECT_WAIT_MS = 10_000;

const numberOrZero = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

function meterOutputs(meter) {
  return {
    online: meter.online,
    power: numberOrZero(meter.values.power_w),
    import_kwh: numberOrZero(meter.values.import_kwh),
    export_kwh: numberOrZero(meter.values.export_kwh),
    today_import_kwh: numberOrZero(meter.today.import_kwh),
    today_export_kwh: numberOrZero(meter.today.export_kwh),
    meter_name: meter.name,
  };
}

const round = (value, decimals) => Math.round(value * 10 ** decimals) / 10 ** decimals;

export const SCENE_ACTIONS = {
  async read_meter(_gladys, { fields, runtime }) {
    logger.info(`Scene action read_meter <- ${fields.device}`);
    const meter = runtime.findByDeviceId(fields.device);
    if (!meter) {
      // The device was deleted or its read head removed from the config.
      return {
        online: false,
        power: 0,
        import_kwh: 0,
        export_kwh: 0,
        today_import_kwh: 0,
        today_export_kwh: 0,
        meter_name: '',
      };
    }
    return meterOutputs(meter);
  },

  async read_all_meters(_gladys, { runtime }) {
    logger.info('Scene action read_all_meters');
    const meters = runtime.meters();
    const sum = (pick) => meters.reduce((total, meter) => total + numberOrZero(pick(meter)), 0);
    return {
      meters_online: meters.filter((meter) => meter.online).length,
      meters_total: meters.length,
      power: round(
        sum((meter) => meter.values.power_w),
        1,
      ),
      today_import_kwh: round(
        sum((meter) => meter.today.import_kwh),
        3,
      ),
      today_export_kwh: round(
        sum((meter) => meter.today.export_kwh),
        3,
      ),
    };
  },

  async reconnect_meter(_gladys, { fields, runtime }) {
    logger.info(`Scene action reconnect_meter <- ${fields.device}`);
    const meter = runtime.findByDeviceId(fields.device);
    if (!meter) {
      return { online: false };
    }
    const endpointId = runtime.endpoints().find((state) => state.platformId === meter.platformId)
      ?.endpoint.id;
    const fresh = endpointId ? runtime.waitForData(endpointId, RECONNECT_WAIT_MS) : false;
    await runtime.reconnect(meter.platformId);
    return { online: await fresh };
  },
};
