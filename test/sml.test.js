import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SmlStreamParser,
  crc16x25,
  decodeTlv,
  extractReadings,
  framePayload,
} from '../src/sml/parser.js';
import { toReadings } from '../src/sml/obis.js';
import {
  SERVER_ID,
  entry,
  frame,
  getListResponse,
  list,
  octet,
  sint,
  typicalFrame,
  uint,
} from './helpers/sml.js';

function collect(chunks) {
  const frames = [];
  const errors = [];
  const parser = new SmlStreamParser({
    onFrame: (f) => frames.push(f),
    onError: (e) => errors.push(e.message),
  });
  for (const chunk of chunks) {
    parser.push(chunk);
  }
  return { frames, errors };
}

test('crc16x25 matches the reference check value', () => {
  // CRC-16/X-25 of "123456789" is 0x906E.
  assert.equal(crc16x25(Buffer.from('123456789')), 0x906e);
});

test('decodeTlv reads scalars, signed values and multi-byte lengths', () => {
  assert.equal(decodeTlv(uint(300, 2)).value, 300);
  assert.equal(decodeTlv(sint(-1234, 4)).value, -1234);
  assert.equal(decodeTlv(uint(2 ** 40 + 5, 8)).value, 2 ** 40 + 5);
  const long = Buffer.alloc(20, 0x41);
  assert.deepEqual(decodeTlv(octet(long)).value, long);
  assert.equal(decodeTlv(Buffer.from([0x01])).value, null);
  assert.deepEqual(decodeTlv(list(uint(1, 1), uint(2, 1))).value, [1, 2]);
});

test('a typical EDL21 frame decodes into normalized readings', () => {
  const { frames } = collect([typicalFrame()]);
  assert.equal(frames.length, 1);
  const readings = toReadings(extractReadings(frames[0]));
  assert.equal(readings.serverId, SERVER_ID);
  assert.equal(readings.manufacturer, 'EMH');
  assert.deepEqual(readings.values, {
    import_kwh: 12345.6789,
    export_kwh: 4321,
    import_t1_kwh: 12345.6789,
    power_w: 1234,
    power_l1_w: 411,
    voltage_l1_v: 230.1,
    current_l1_a: 5.12,
  });
});

test('a negative power means feeding into the grid', () => {
  const { frames } = collect([typicalFrame({ power: -2500 })]);
  assert.equal(toReadings(extractReadings(frames[0])).values.power_w, -2500);
});

test('the stream parser reassembles frames split across chunks, after garbage', () => {
  const bytes = Buffer.concat([Buffer.from([0x00, 0x42, 0x1b]), typicalFrame(), typicalFrame()]);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 7) {
    chunks.push(bytes.subarray(i, i + 7));
  }
  const { frames, errors } = collect(chunks);
  assert.equal(frames.length, 2);
  assert.deepEqual(errors, []);
});

test('a frame with a bad CRC is dropped, the next one is kept', () => {
  const bad = typicalFrame();
  bad[bad.length - 1] ^= 0xff;
  const { frames, errors } = collect([bad, typicalFrame()]);
  assert.equal(frames.length, 1);
  assert.deepEqual(errors, ['SML frame CRC mismatch']);
});

test('a truncated frame followed by a new one resynchronizes', () => {
  const full = typicalFrame();
  const { frames, errors } = collect([full.subarray(0, 40), full]);
  assert.equal(frames.length, 1);
  assert.deepEqual(errors, ['Truncated SML frame']);
});

test('escaped escape sequences inside the payload are restored', () => {
  // A 4-byte aligned 1b1b1b1b inside the payload is doubled on the wire.
  const value = octet(Buffer.from([0x1b, 0x1b, 0x1b, 0x1b, 0x1b, 0x1b, 0x1b]));
  const payload = getListResponse(SERVER_ID, [entry('1-0:96.1.0', value)]);
  const raw = frame(payload);
  const { frames } = collect([raw]);
  assert.equal(frames.length, 1);
  assert.ok(framePayload(frames[0]).includes(Buffer.from([0x1b, 0x1b, 0x1b, 0x1b, 0x1b])));
  assert.doesNotThrow(() => extractReadings(frames[0]));
});

test('a meter without server id entry keeps the GetListResponse server id', () => {
  const payload = getListResponse('0901020304', [
    entry('1-0:1.8.0', uint(1000, 4), { unit: 30, scaler: 0 }),
  ]);
  const readings = toReadings(extractReadings(frame(payload)));
  assert.equal(readings.serverId, '0901020304');
  assert.deepEqual(readings.values, { import_kwh: 1 });
});
