// -----------------------------------------------------------------------------
// Buttons of the Configuration screen (manifest `actions`). The resolved
// multi-language message is displayed under the button.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { MESSAGES, joinMessages } from './i18n.js';

const logger = createLogger({ name: 'actions' });

// Under the 30 s `timeout_seconds` of the manifest action.
const TEST_WAIT_MS = 15_000;

function describe(runtime, state) {
  const label = state.endpoint.label ?? state.endpoint.id;
  const meter = state.platformId ? runtime.meterView(state.platformId) : null;
  if (!meter || state.online !== true) {
    return MESSAGES.testNoData(label);
  }
  const details = [];
  if (typeof meter.values.import_kwh === 'number') {
    details.push(`${meter.values.import_kwh} kWh`);
  }
  if (typeof meter.values.power_w === 'number') {
    details.push(`${meter.values.power_w} W`);
  }
  return MESSAGES.testOk(label, details.join(', ') || meter.platformId);
}

export const ACTIONS = {
  // Wait for a fresh reading of every read head, then report what came in.
  async test_connection(_gladys, { runtime }) {
    const states = runtime.endpoints();
    logger.info(`Action test_connection on ${states.length} read head(s)`);
    if (states.length === 0) {
      return MESSAGES.noMeterConfigured;
    }
    await Promise.all(
      states.map((state) =>
        state.online === true && state.lastFrameAt !== null
          ? Promise.resolve(true)
          : runtime.waitForData(state.endpoint.id, TEST_WAIT_MS),
      ),
    );
    return joinMessages(runtime.endpoints().map((state) => describe(runtime, state)));
  },

  // Re-open every read head session (after moving or rebooting a head).
  async reconnect_all(_gladys, { runtime }) {
    logger.info('Action reconnect_all');
    await runtime.reconnectAll();
    return MESSAGES.reconnecting;
  },
};
