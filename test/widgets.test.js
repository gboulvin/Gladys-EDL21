import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  METERS_SUMMARY_WIDGET,
  METER_OVERVIEW_WIDGET,
  WIDGETS,
  refreshWidgets,
} from '../src/widgets.js';
import { METER_A, METER_B, readings, setup } from './helpers/runtime.js';

const get = (ctx, key, settings = {}) =>
  WIDGETS[key].get(ctx.gladys, { settings, language: 'en', units: 'metric', runtime: ctx.runtime });

async function withMeters(t) {
  const ctx = await setup();
  t.after(ctx.stop);
  await ctx.push(
    'tcp://10.0.0.5:8888',
    readings(METER_A, { import_kwh: 1000.123, export_kwh: 20, power_w: -800 }),
  );
  await ctx.push('tasmota://10.0.0.6:80', readings(METER_B, { import_kwh: 5 }));
  return ctx;
}

test('without any meter, both widgets show a valid empty state', async (t) => {
  const ctx = await setup();
  t.after(ctx.stop);
  for (const key of Object.keys(WIDGETS)) {
    const content = await get(ctx, key);
    assert.deepEqual(validateWidgetContent(content), []);
    assert.equal(content.components[0].type, 'text');
  }
});

test('every widget content is rendered exactly as sent', async (t) => {
  const ctx = await withMeters(t);
  for (const key of Object.keys(WIDGETS)) {
    assert.deepEqual(validateWidgetContent(await get(ctx, key)), [], key);
  }
  const second = ctx.runtime.meters()[1];
  const content = await get(ctx, METER_OVERVIEW_WIDGET, { device: second.deviceId });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components[0].text, second.name);
});

test('the live tiles reference features the meter publishes', async (t) => {
  const ctx = await withMeters(t);
  const featureIds = new Set(
    ctx.gladys.fake.discoveredDevices.flatMap((d) => d.features.map((f) => f.external_id)),
  );
  const tiles = (await get(ctx, METER_OVERVIEW_WIDGET)).components.filter((c) => c.device_feature);
  assert.equal(tiles.length, 3);
  for (const tile of tiles) {
    assert.ok(featureIds.has(tile.device_feature), tile.device_feature);
  }
});

test('the overview shows the feed-in direction', async (t) => {
  const ctx = await withMeters(t);
  const status = (await get(ctx, METER_OVERVIEW_WIDGET)).components.find(
    (c) => c.type === 'status',
  );
  assert.equal(status.items[1].value.en, 'Feeding into the grid');
});

test('the summary lists every meter', async (t) => {
  const ctx = await withMeters(t);
  const content = await get(ctx, METERS_SUMMARY_WIDGET);
  const list = content.components.find((c) => c.type === 'card-list');
  assert.equal(list.items.length, 2);
  assert.equal(content.components[0].value, -800);
});

test('the reconnect button is handled and answers a short toast', async (t) => {
  const ctx = await withMeters(t);
  const button = (await get(ctx, METER_OVERVIEW_WIDGET)).components.find(
    (c) => c.type === 'button',
  );
  const message = await WIDGETS[METER_OVERVIEW_WIDGET].action(ctx.gladys, {
    actionKey: button.action.key,
    params: button.action.params,
    settings: {},
    runtime: ctx.runtime,
  });
  for (const lang of ['en', 'fr', 'de', 'es']) {
    assert.ok(message[lang] && message[lang].length <= 200, lang);
  }
  assert.equal(ctx.sources.get('tcp://10.0.0.5:8888').reconnects, 1);
});

test('an unknown widget action fails, so the user sees the error', async (t) => {
  const ctx = await withMeters(t);
  await assert.rejects(
    WIDGETS[METER_OVERVIEW_WIDGET].action(ctx.gladys, {
      actionKey: 'unknown',
      params: {},
      settings: {},
      runtime: ctx.runtime,
    }),
    /Unknown widget action/,
  );
});

test('refreshWidgets nudges every widget', () => {
  const gladys = createFakeGladys();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, Object.keys(WIDGETS));
});
