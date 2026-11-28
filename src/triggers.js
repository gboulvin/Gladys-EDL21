// -----------------------------------------------------------------------------
// Scene triggers (manifest `scene_triggers`, Gladys 5.1+).
//
// A trigger says "this happened": one event per transition, never one per
// reading. The thresholds on a single value (power above 2 kW...) are already
// covered by the native device-feature triggers of Gladys; these triggers add
// what a single state cannot express — a change of direction of the energy
// flow, a hysteresis-protected consumption alert, a read head going silent.
//
// Event `data` only carries keys declared in the trigger `fields` (filters)
// and `variables` (exposed as {{triggerEvent.data.<key>}}): the core drops
// any other key (see test/triggers.test.js).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'triggers' });

export const TRIGGERS = {
  GRID_DIRECTION_CHANGED: 'grid_direction_changed',
  CONSUMPTION_THRESHOLD: 'consumption_threshold',
  METER_CONNECTION_CHANGED: 'meter_connection_changed',
};

export const TRIGGER_KEYS = Object.values(TRIGGERS);

// Below this absolute power the direction is "unchanged": a meter idling
// around 0 W must not flip-flop between import and export.
export const DIRECTION_DEADBAND_W = 20;

// The consumption alert ends 10 % under the threshold.
export const THRESHOLD_HYSTERESIS = 0.9;

export function createTriggerEngine(gladys) {
  const states = new Map();

  function stateOf(platformId) {
    if (!states.has(platformId)) {
      states.set(platformId, { direction: null, consumption: null });
    }
    return states.get(platformId);
  }

  async function fire(key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
      logger.info(`Scene event ${key} <- ${JSON.stringify(data)}`);
    } catch (err) {
      logger.error(`Scene event ${key} failed`, err);
    }
  }

  return {
    /**
     * @param {{ platformId: string, deviceId: string, name: string,
     *   values: Record<string, number> }} meter
     * @param {{ high_power_threshold: number }} config
     */
    async onReadings(meter, config) {
      const power = meter.values.power_w;
      if (typeof power !== 'number') {
        return;
      }
      const state = stateOf(meter.platformId);

      let direction = state.direction;
      if (power > DIRECTION_DEADBAND_W) {
        direction = 'import';
      } else if (power < -DIRECTION_DEADBAND_W) {
        direction = 'export';
      }
      if (state.direction !== null && direction !== state.direction) {
        await fire(TRIGGERS.GRID_DIRECTION_CHANGED, {
          device: meter.deviceId,
          direction,
          power,
          meter_name: meter.name,
        });
      }
      state.direction = direction;

      const threshold = config.high_power_threshold;
      if (threshold > 0) {
        let consumption = state.consumption;
        if (power >= threshold) {
          consumption = 'above';
        } else if (power < threshold * THRESHOLD_HYSTERESIS || consumption === null) {
          consumption = 'below';
        }
        if (state.consumption !== null && consumption !== state.consumption) {
          await fire(TRIGGERS.CONSUMPTION_THRESHOLD, {
            device: meter.deviceId,
            state: consumption,
            power,
            threshold,
            meter_name: meter.name,
          });
        }
        state.consumption = consumption;
      }
    },

    /** Called on a confirmed transition only (online -> offline or back). */
    async onConnectionChanged(meter, online) {
      await fire(TRIGGERS.METER_CONNECTION_CHANGED, {
        device: meter.deviceId,
        status: online ? 'online' : 'offline',
        meter_name: meter.name,
      });
    },

    reset() {
      states.clear();
    },
  };
}
