import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { FEATURES, buildDevice, buildStates, meterName, transportEntry } from '../src/devices.js';
import { ACTIONS } from '../src/actions.js';
import { METER_A, readings, setup } from './helpers/runtime.js';

const ALL_KEYS = Object.keys(FEATURES);

test('a meter sending every value is accepted by Gladys, every feature complete', async () => {
  const gladys = createFakeGladys();
  const device = buildDevice(gladys, { platformId: METER_A, keys: ALL_KEYS });
  assert.equal(device.features.length, ALL_KEYS.length);
  for (const feature of device.features) {
    for (const column of ['name', 'min', 'max', 'read_only', 'has_feedback', 'unit']) {
      assert.notEqual(feature[column], undefined, `${feature.external_id}: ${column}`);
    }
    assert.equal(feature.read_only, true);
  }
  // The fake Gladys refuses what the host API refuses (category, unit...).
  await gladys.publishDiscoveredDevices([device]);
  assert.equal(gladys.fake.discoveredDevices.length, 1);
});

test('states are only built for known features with finite values', () => {
  const gladys = createFakeGladys();
  const states = buildStates(gladys, METER_A, { power_w: 5, frequency_hz: 50, import_kwh: NaN });
  assert.deepEqual(states, [
    { device_feature_external_id: `ext:test-integration:meter:${METER_A}:power_w`, state: 5 },
  ]);
});

test('meter names: label first, then manufacturer and id suffix', () => {
  assert.equal(meterName({ label: 'Garage', platformId: 'x' }), 'Garage');
  assert.equal(
    meterName({ manufacturer: 'EMH', platformId: '0a01454d480000b8e9f1' }),
    'EDL21 EMH 00b8e9f1',
  );
});

test('the transport badge follows the read head', () => {
  const gladys = createFakeGladys();
  assert.equal(transportEntry(gladys, { platformId: 'x', online: true }).transport, 'local');
  assert.equal(transportEntry(gladys, { platformId: 'x', online: false }).transport, 'unreachable');
});

test('test_connection reports every read head in the four languages', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await ctx.push('tcp://10.0.0.5:8888', readings(METER_A, { import_kwh: 12.5, power_w: 300 }));
  const pending = ACTIONS.test_connection(ctx.gladys, { runtime: ctx.runtime });
  t.mock.timers.tick(15_000);
  const message = await pending;
  assert.deepEqual(Object.keys(message).sort(), ['de', 'en', 'es', 'fr']);
  assert.match(message.en, /Home: OK \(12\.5 kWh, 300 W\)/);
  assert.match(message.en, /tasmota:\/\/10\.0\.0\.6:80: no data received/);
});

test('reconnect_all re-opens every read head', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ACTIONS.reconnect_all(ctx.gladys, { runtime: ctx.runtime });
  for (const source of ctx.sources.values()) {
    assert.equal(source.reconnects, 1);
  }
});
