import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METER_A, readings, setup } from './helpers/runtime.js';
import { TRIGGERS } from '../src/triggers.js';
import { fallbackPlatformId } from '../src/runtime.js';

const TCP = 'tcp://10.0.0.5:8888';
const TASMOTA = 'tasmota://10.0.0.6:80';

test('every configured read head gets a started source', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  assert.deepEqual([...ctx.sources.keys()], [TCP, TASMOTA]);
  for (const source of ctx.sources.values()) {
    assert.equal(source.started, 1);
  }
});

test('no read head configured: disconnected with an explanation', async (t) => {
  const ctx = await setup({ meters: '' });
  t.after(ctx.stop);
  assert.equal(ctx.gladys.fake.connectionStatus.connected, false);
  assert.match(ctx.gladys.fake.connectionStatus.message.en, /No read head/);
});

test('a first reading publishes the meter with the features it sends', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push(TCP, readings(METER_A, { import_kwh: 100.5, power_w: 420 }));
  const [device] = ctx.gladys.fake.discoveredDevices;
  assert.equal(device.name, 'Home');
  assert.equal(device.external_id, `ext:test-integration:meter:${METER_A}`);
  assert.deepEqual(
    device.features.map((f) => f.external_id.split(':').at(-1)),
    ['import_kwh', 'power_w'],
  );
  assert.equal(ctx.gladys.fake.lastState(`${device.external_id}:power_w`), 420);
  assert.equal(ctx.gladys.fake.lastState(`${device.external_id}:import_kwh`), 100.5);
});

test('a new value from the meter (extended data unlocked) re-publishes the discovery', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push(TCP, readings(METER_A, { import_kwh: 100.5 }));
  await ctx.push(TCP, readings(METER_A, { import_kwh: 100.6, power_w: 300 }));
  const [device] = ctx.gladys.fake.discoveredDevices;
  assert.equal(device.features.length, 2);
});

test('states are throttled to the publication interval', async (t) => {
  const ctx = await setup({ publish_interval: 10 });
  t.after(ctx.stop);
  await ctx.push(TCP, readings(METER_A, { power_w: 100 }));
  ctx.clock.now += 2_000;
  await ctx.push(TCP, readings(METER_A, { power_w: 200 }));
  const id = `ext:test-integration:meter:${METER_A}:power_w`;
  assert.equal(ctx.gladys.fake.lastState(id), 100, 'too early, not published');
  ctx.clock.now += 10_000;
  await ctx.push(TCP, readings(METER_A, { power_w: 300 }));
  assert.equal(ctx.gladys.fake.lastState(id), 300);
});

test('a silent read head goes offline, then back online, with transports and triggers', async (t) => {
  const ctx = await setup({ offline_timeout: 60 });
  t.after(ctx.stop);
  await ctx.push(TCP, readings(METER_A, { power_w: 100 }));
  const deviceId = `ext:test-integration:meter:${METER_A}`;
  assert.equal(ctx.gladys.fake.transports.at(-1).transport, 'local');

  ctx.clock.now += 61_000;
  await ctx.runtime.checkTimeouts();
  const offline = ctx.gladys.fake.transports
    .filter((e) => e.device_external_id === deviceId)
    .at(-1);
  assert.equal(offline.transport, 'unreachable');
  assert.equal(ctx.gladys.fake.connectionStatus.connected, false);
  const events = () =>
    ctx.gladys.fake.sceneEvents.filter((e) => e.key === TRIGGERS.METER_CONNECTION_CHANGED);
  assert.equal(events().length, 1);
  assert.deepEqual(events()[0].data, { device: deviceId, status: 'offline', meter_name: 'Home' });

  await ctx.push(TCP, readings(METER_A, { power_w: 120 }));
  assert.equal(events().length, 2);
  assert.equal(events()[1].data.status, 'online');
  assert.ok(ctx.widgetNudges > 0, 'the widgets follow the status');
});

test('a meter never seen does not fire a connection trigger', async (t) => {
  const ctx = await setup({ offline_timeout: 60 });
  t.after(ctx.stop);
  ctx.clock.now += 61_000;
  await ctx.runtime.checkTimeouts();
  assert.equal(ctx.gladys.fake.sceneEvents.length, 0);
});

test('today counters start from the first reading of the day', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push(TCP, readings(METER_A, { import_kwh: 100, export_kwh: 50 }));
  ctx.clock.now += 3_600_000;
  await ctx.push(TCP, readings(METER_A, { import_kwh: 101.25, export_kwh: 52 }));
  const [meter] = ctx.runtime.meters();
  assert.deepEqual(meter.today, { import_kwh: 1.25, export_kwh: 2 });

  // Next day: a new baseline.
  ctx.clock.now = Date.parse('2026-06-02T00:05:00');
  await ctx.push(TCP, readings(METER_A, { import_kwh: 103, export_kwh: 52 }));
  assert.deepEqual(ctx.runtime.meters()[0].today, { import_kwh: 0, export_kwh: 0 });
});

test('a meter without server id is keyed on its read head', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push(TASMOTA, readings(null, { import_kwh: 5 }, { manufacturer: null }));
  const [meter] = ctx.runtime.meters();
  assert.equal(meter.platformId, 'ep-10-0-0-6-80');
  assert.equal(fallbackPlatformId({ host: 'My.Head', port: 23 }), 'ep-my-head-23');
});

test('known meters are published at startup, before their read head answers', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push(TCP, readings(METER_A, { import_kwh: 1 }));
  await ctx.runtime.configure(ctx.runtime.config);
  assert.equal(ctx.gladys.fake.discoveredDevices.length, 1);
  assert.equal(ctx.runtime.meters()[0].online, false);
});

test('reconnect re-opens the read head of the meter', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push(TCP, readings(METER_A, { import_kwh: 1 }));
  assert.equal(await ctx.runtime.reconnect(METER_A), true);
  assert.equal(ctx.sources.get(TCP).reconnects, 1);
  assert.equal(await ctx.runtime.reconnect('unknown'), false);
});
