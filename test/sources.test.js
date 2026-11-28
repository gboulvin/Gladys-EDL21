import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createTcpSource } from '../src/meters/tcpSource.js';
import { createTasmotaSource, mapTasmotaStatus } from '../src/meters/tasmotaSource.js';
import { parseEndpoint } from '../src/config.js';
import { SERVER_ID, typicalFrame } from './helpers/sml.js';

// A socket that never touches the network.
function fakeConnect(sockets) {
  return (options) => {
    const socket = new EventEmitter();
    socket.options = options;
    socket.destroyed = false;
    socket.setTimeout = () => {};
    socket.destroy = () => {
      if (!socket.destroyed) {
        socket.destroyed = true;
        socket.emit('close');
      }
    };
    sockets.push(socket);
    return socket;
  };
}

test('the TCP source decodes the frames the read head streams', () => {
  const sockets = [];
  const received = [];
  const source = createTcpSource(
    parseEndpoint('10.0.0.5:8888'),
    { onReadings: (r) => received.push(r), onError: () => {} },
    { connect: fakeConnect(sockets) },
  );
  source.start();
  assert.deepEqual(sockets[0].options, { host: '10.0.0.5', port: 8888 });
  sockets[0].emit('connect');
  const bytes = typicalFrame();
  sockets[0].emit('data', bytes.subarray(0, 50));
  sockets[0].emit('data', bytes.subarray(50));
  assert.equal(received.length, 1);
  assert.equal(received[0].serverId, SERVER_ID);
  assert.equal(received[0].values.power_w, 1234);
  source.stop();
});

test('the TCP source retries after a closed connection, and stops for good', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sockets = [];
  const source = createTcpSource(
    parseEndpoint('10.0.0.5:8888'),
    { onReadings: () => {}, onError: () => {} },
    { connect: fakeConnect(sockets) },
  );
  source.start();
  sockets[0].emit('error', new Error('ECONNREFUSED'));
  sockets[0].destroy();
  t.mock.timers.tick(2_000);
  assert.equal(sockets.length, 2, 'retried after the back-off');
  source.reconnect();
  assert.equal(sockets.length, 3, 'reconnect opens a new session right away');
  source.stop();
  t.mock.timers.tick(120_000);
  assert.equal(sockets.length, 3, 'no retry once stopped');
});

test('Tasmota sensor names are mapped by OBIS code or usual label', () => {
  const readings = mapTasmotaStatus({
    Time: '2026-06-01T08:00:00',
    SML: {
      Total_in: 12345.678,
      Total_out: '42.5',
      Power_curr: -310,
      Power_L1: 100,
      Volt_p2: 231.2,
      Amperage_p3: 1.5,
      Meter_Number: '1 EMH00 1234 5678',
      Unknown: 3,
    },
    MT681: { '1_8_1': 100 },
  });
  assert.equal(readings.serverId, '1emh0012345678');
  assert.deepEqual(readings.values, {
    import_kwh: 12345.678,
    export_kwh: 42.5,
    power_w: -310,
    power_l1_w: 100,
    voltage_l2_v: 231.2,
    current_l3_a: 1.5,
    import_t1_kwh: 100,
  });
});

test('the Tasmota source polls Status 10 with the password, never logging it', async () => {
  const urls = [];
  const received = [];
  const errors = [];
  const fetch = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ StatusSNS: { SML: { Total_in: 1, Power_cur: 2 } } }) };
  };
  const source = createTasmotaSource(
    parseEndpoint('http://10.0.0.6'),
    { onReadings: (r) => received.push(r), onError: (e) => errors.push(e) },
    { fetch, password: 's3cret', intervalMs: 60_000 },
  );
  await source.start();
  source.stop();
  const url = new URL(urls[0]);
  assert.equal(url.host, '10.0.0.6');
  assert.equal(url.searchParams.get('cmnd'), 'Status 10');
  assert.equal(url.searchParams.get('password'), 's3cret');
  assert.deepEqual(received[0].values, { import_kwh: 1, power_w: 2 });
  assert.deepEqual(errors, []);
});

test('a Tasmota answer without any SML value is an error', async () => {
  const errors = [];
  const source = createTasmotaSource(
    parseEndpoint('http://10.0.0.6'),
    { onReadings: () => {}, onError: (e) => errors.push(e.message) },
    { fetch: async () => ({ ok: true, json: async () => ({ StatusSNS: { Time: 'x' } }) }) },
  );
  await source.start();
  source.stop();
  assert.match(errors[0], /No known SML value/);
});
