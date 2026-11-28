import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseEndpoint, parseEndpoints } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig coerces numeric strings and clamps them to their bounds', () => {
  const config = normalizeConfig({ publish_interval: '30', offline_timeout: '1', meters: 'x' });
  assert.equal(config.publish_interval, 30);
  assert.equal(config.offline_timeout, 15);
  assert.equal(normalizeConfig({ high_power_threshold: 'abc' }).high_power_threshold, 3000);
});

test('parseEndpoint understands raw TCP, Tasmota and labels', () => {
  assert.deepEqual(parseEndpoint('192.168.1.50:8888'), {
    id: 'tcp://192.168.1.50:8888',
    type: 'tcp',
    label: null,
    host: '192.168.1.50',
    port: 8888,
  });
  assert.equal(parseEndpoint('tcp://head.local:23').id, 'tcp://head.local:23');
  assert.deepEqual(parseEndpoint(' Garage = http://192.168.1.60/ '), {
    id: 'tasmota://192.168.1.60:80',
    type: 'tasmota',
    label: 'Garage',
    host: '192.168.1.60',
    port: 80,
  });
  assert.equal(parseEndpoint('tasmota://hichi:8080').port, 8080);
});

test('parseEndpoint refuses what it cannot reach', () => {
  for (const text of ['192.168.1.50', 'host:0', 'host:70000', 'http://a/b', 'bad host:23', '']) {
    assert.equal(parseEndpoint(text), null, text);
  }
});

test('parseEndpoints splits, de-duplicates and reports invalid entries', () => {
  const { endpoints, invalid } = parseEndpoints(
    '10.0.0.5:8888,\n10.0.0.5:8888; http://10.0.0.6, nonsense',
  );
  assert.deepEqual(
    endpoints.map((e) => e.id),
    ['tcp://10.0.0.5:8888', 'tasmota://10.0.0.6:80'],
  );
  assert.deepEqual(invalid, ['nonsense']);
});
