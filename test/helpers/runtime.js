// A runtime wired to the fake Gladys of the SDK and to fake read heads: the
// tests push readings by hand and move a fake clock.

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createRuntime } from '../../src/runtime.js';
import { createStore } from '../../src/store.js';
import { normalizeConfig } from '../../src/config.js';

export const METER_A = 'a1b2c3d4e5f6';
export const METER_B = 'f6e5d4c3b2a1';

export function readings(serverId, values, extra = {}) {
  return { serverId, manufacturer: 'EMH', serial: null, values, ...extra };
}

export async function setup(rawConfig = {}) {
  const gladys = createFakeGladys();
  const store = createStore(null);
  const clock = { now: Date.parse('2026-06-01T08:00:00') };
  const sources = new Map();
  let widgetNudges = 0;
  const runtime = createRuntime({
    gladys,
    store,
    now: () => clock.now,
    onWidgetsChanged: () => {
      widgetNudges += 1;
    },
    sourceFactory(endpoint) {
      const source = { endpoint, started: 0, stopped: 0, reconnects: 0 };
      source.start = () => {
        source.started += 1;
      };
      source.stop = () => {
        source.stopped += 1;
      };
      source.reconnect = () => {
        source.reconnects += 1;
      };
      sources.set(endpoint.id, source);
      return source;
    },
  });
  await runtime.configure(
    normalizeConfig({ meters: 'Home=10.0.0.5:8888, http://10.0.0.6', ...rawConfig }),
  );
  return {
    gladys,
    store,
    clock,
    runtime,
    sources,
    get widgetNudges() {
      return widgetNudges;
    },
    push: (endpointId, r) => runtime.handleReadings(endpointId, r),
    stop: () => runtime.stop(),
  };
}
