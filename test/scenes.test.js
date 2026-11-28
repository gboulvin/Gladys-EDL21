import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { METER_A, METER_B, readings, setup } from './helpers/runtime.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);

function assertDeclared(key, outputs) {
  const action = manifest.scene_actions.find((entry) => entry.key === key);
  const declared = action.outputs.map((output) => [output.key, output.type]);
  for (const [name, value] of Object.entries(outputs)) {
    const match = declared.find(([outputKey]) => outputKey === name);
    assert.ok(match, `${key}: output "${name}" is not declared`);
    assert.equal(typeof value, match[1], `${key}: output "${name}" must be a ${match[1]}`);
  }
}

test('read_meter returns the declared outputs of the chosen meter', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push('tcp://10.0.0.5:8888', readings(METER_A, { import_kwh: 10, power_w: -300 }));
  const [meter] = ctx.runtime.meters();
  const outputs = await SCENE_ACTIONS.read_meter(ctx.gladys, {
    fields: { device: meter.deviceId },
    runtime: ctx.runtime,
  });
  assert.deepEqual(outputs, {
    online: true,
    power: -300,
    import_kwh: 10,
    export_kwh: 0,
    today_import_kwh: 0,
    today_export_kwh: 0,
    meter_name: 'Home',
  });
  assertDeclared('read_meter', outputs);
});

test('read_meter on an unknown device answers offline instead of failing', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  const outputs = await SCENE_ACTIONS.read_meter(ctx.gladys, {
    fields: { device: 'ext:test-integration:meter:gone' },
    runtime: ctx.runtime,
  });
  assert.equal(outputs.online, false);
  assertDeclared('read_meter', outputs);
});

test('read_all_meters sums every meter', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push('tcp://10.0.0.5:8888', readings(METER_A, { power_w: 1000 }));
  await ctx.push('tasmota://10.0.0.6:80', readings(METER_B, { power_w: -250.5 }));
  const outputs = await SCENE_ACTIONS.read_all_meters(ctx.gladys, {
    fields: {},
    runtime: ctx.runtime,
  });
  assert.equal(outputs.meters_total, 2);
  assert.equal(outputs.meters_online, 2);
  assert.equal(outputs.power, 749.5);
  assertDeclared('read_all_meters', outputs);
});

test('reconnect_meter re-opens the read head and reports fresh data', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push('tcp://10.0.0.5:8888', readings(METER_A, { power_w: 1 }));
  const source = ctx.sources.get('tcp://10.0.0.5:8888');
  // The fake read head answers right after the reconnection.
  source.reconnect = () => {
    source.reconnects += 1;
    setImmediate(() => ctx.push('tcp://10.0.0.5:8888', readings(METER_A, { power_w: 2 })));
  };
  const [meter] = ctx.runtime.meters();
  const outputs = await SCENE_ACTIONS.reconnect_meter(ctx.gladys, {
    fields: { device: meter.deviceId },
    runtime: ctx.runtime,
  });
  assert.deepEqual(outputs, { online: true });
  assert.equal(source.reconnects, 1);
  assertDeclared('reconnect_meter', outputs);
});
