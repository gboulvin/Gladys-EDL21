import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { TRIGGERS, TRIGGER_KEYS, createTriggerEngine } from '../src/triggers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const config = { high_power_threshold: 3000 };
const meter = (power) => ({
  platformId: 'm1',
  deviceId: 'ext:test-integration:meter:m1',
  name: 'Home',
  values: { power_w: power },
});

async function run(powers) {
  const gladys = createFakeGladys();
  const engine = createTriggerEngine(gladys);
  for (const power of powers) {
    await engine.onReadings(meter(power), config);
  }
  return gladys.fake.sceneEvents;
}

test('a direction change fires once, the dead band never flips it', async () => {
  const events = await run([500, 10, -10, 5, -800, -900, 15, 400]);
  const direction = events.filter((e) => e.key === TRIGGERS.GRID_DIRECTION_CHANGED);
  assert.deepEqual(
    direction.map((e) => [e.data.direction, e.data.power]),
    [
      ['export', -800],
      ['import', 400],
    ],
  );
});

test('the first reading sets the state silently', async () => {
  assert.deepEqual(await run([-500]), []);
  assert.deepEqual(await run([5000]), []);
});

test('the consumption threshold fires above, and below only under the hysteresis', async () => {
  const events = await run([1000, 3200, 2900, 3100, 2600, 1000]);
  const threshold = events.filter((e) => e.key === TRIGGERS.CONSUMPTION_THRESHOLD);
  assert.deepEqual(
    threshold.map((e) => [e.data.state, e.data.power]),
    [
      ['above', 3200],
      ['below', 2600],
    ],
  );
});

test('a threshold of 0 disables the consumption trigger', async () => {
  const gladys = createFakeGladys();
  const engine = createTriggerEngine(gladys);
  for (const power of [100, 9000, 100]) {
    await engine.onReadings(meter(power), { high_power_threshold: 0 });
  }
  assert.equal(gladys.fake.sceneEvents.length, 0);
});

test('every event only carries keys its trigger declares, as primitives', async () => {
  const gladys = createFakeGladys();
  const engine = createTriggerEngine(gladys);
  for (const power of [100, 4000, -500]) {
    await engine.onReadings(meter(power), config);
  }
  await engine.onConnectionChanged(meter(0), false);
  const fired = new Set(gladys.fake.sceneEvents.map((e) => e.key));
  assert.deepEqual([...fired].sort(), [...TRIGGER_KEYS].sort());
  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = manifest.scene_triggers.find((entry) => entry.key === key);
    const declared = [...trigger.fields, ...trigger.variables].map((entry) => entry.key);
    for (const [name, value] of Object.entries(data)) {
      assert.ok(declared.includes(name), `${key}: data.${name} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${name}`);
    }
    // Select filters only match values among their options.
    for (const field of trigger.fields.filter((f) => f.options)) {
      assert.ok(
        field.options.some((option) => option.value === data[field.key]),
        `${key}: ${field.key}="${data[field.key]}" is not an option`,
      );
    }
  }
});
