// -----------------------------------------------------------------------------
// Minimal SML encoder, for the tests only: builds the frames a real EDL21
// meter sends, so the decoder is checked against bytes rather than against
// its own output.
// -----------------------------------------------------------------------------

import { crc16x25 } from '../../src/sml/parser.js';

function tl(type, length) {
  // Scalars count their own TL bytes in the length, lists do not.
  let tlBytes = 1;
  if (type !== 0x7) {
    while (length + tlBytes >= 16 ** tlBytes) {
      tlBytes += 1;
    }
    length += tlBytes;
  } else {
    while (length >= 16 ** tlBytes) {
      tlBytes += 1;
    }
  }
  const bytes = [];
  for (let i = tlBytes - 1; i >= 0; i -= 1) {
    bytes.push((length >> (4 * i)) & 0x0f);
  }
  bytes[0] |= type << 4;
  for (let i = 0; i < bytes.length - 1; i += 1) {
    bytes[i] |= 0x80;
  }
  return Buffer.from(bytes);
}

export const none = () => Buffer.from([0x01]);
export const octet = (data) => {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'hex');
  return Buffer.concat([tl(0x0, buf.length), buf]);
};
export const bool = (value) => Buffer.from([0x42, value ? 1 : 0]);
function int(type, value, bytes) {
  const buf = Buffer.alloc(bytes);
  let v = BigInt(value);
  if (v < 0n) {
    v += 1n << BigInt(bytes * 8);
  }
  for (let i = bytes - 1; i >= 0; i -= 1) {
    buf[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return Buffer.concat([tl(type, bytes), buf]);
}
export const uint = (value, bytes = 4) => int(0x6, value, bytes);
export const sint = (value, bytes = 4) => int(0x5, value, bytes);
export const list = (...items) => Buffer.concat([tl(0x7, items.length), ...items]);

const OBIS_PATTERN = /^(\d+)-(\d+):(\d+)\.(\d+)\.(\d+)(?:\*(\d+))?$/;
export function obis(code) {
  const [, a, b, c, d, e, f = '255'] = OBIS_PATTERN.exec(code);
  return octet(Buffer.from([a, b, c, d, e, f].map(Number)));
}

/** One SML_ListEntry. */
export function entry(code, value, { unit = null, scaler = 0 } = {}) {
  return list(
    obis(code),
    none(),
    none(),
    unit === null ? none() : uint(unit, 1),
    sint(scaler, 1),
    value,
    none(),
  );
}

function message(tag, body) {
  return Buffer.concat([
    list(octet('0001'), uint(0, 1), uint(0, 1), list(uint(tag, 2), body), uint(0, 2)),
    Buffer.from([0x00]),
  ]);
}

export const openResponse = () =>
  message(
    0x0101,
    list(none(), none(), octet('0102'), octet('0a01454d480000000001'), none(), none()),
  );
export const closeResponse = () => message(0x0201, list(none()));
export function getListResponse(serverId, entries) {
  return message(
    0x0701,
    list(none(), octet(serverId), none(), none(), list(...entries), none(), none()),
  );
}

/** A complete SML file: escape sequences, fill bytes and CRC. */
export function frame(payload, { corruptCrc = false } = {}) {
  const fill = (4 - (payload.length % 4)) % 4;
  const padded = Buffer.concat([payload, Buffer.alloc(fill)]);
  const chunks = [];
  for (let i = 0; i < padded.length; i += 4) {
    const chunk = padded.subarray(i, i + 4);
    chunks.push(chunk);
    if (chunk.equals(Buffer.from([0x1b, 0x1b, 0x1b, 0x1b]))) {
      chunks.push(chunk);
    }
  }
  const body = Buffer.concat([
    Buffer.from([0x1b, 0x1b, 0x1b, 0x1b, 0x01, 0x01, 0x01, 0x01]),
    ...chunks,
    Buffer.from([0x1b, 0x1b, 0x1b, 0x1b, 0x1a, fill]),
  ]);
  const crc = crc16x25(body) ^ (corruptCrc ? 0xffff : 0);
  return Buffer.concat([body, Buffer.from([crc & 0xff, crc >> 8])]);
}

export const SERVER_ID = '0a01454d480000b8e9f1';

/** What a typical bidirectional three-phase EDL21 meter sends. */
export function typicalFrame({ importWh = 12345678.9, exportWh = 4321000, power = 1234 } = {}) {
  return frame(
    Buffer.concat([
      openResponse(),
      getListResponse(SERVER_ID, [
        entry('129-129:199.130.3', octet(Buffer.from('EMH'))),
        entry('1-0:0.0.9', octet(SERVER_ID)),
        entry('1-0:1.8.0', uint(Math.round(importWh * 10), 8), { unit: 30, scaler: -1 }),
        entry('1-0:2.8.0', uint(Math.round(exportWh * 10), 8), { unit: 30, scaler: -1 }),
        entry('1-0:1.8.1', uint(Math.round(importWh * 10), 8), { unit: 30, scaler: -1 }),
        entry('1-0:16.7.0', sint(power, 4), { unit: 27, scaler: 0 }),
        entry('1-0:36.7.0', sint(Math.round(power / 3), 4), { unit: 27 }),
        entry('1-0:32.7.0', uint(2301, 2), { unit: 35, scaler: -1 }),
        entry('1-0:31.7.0', uint(512, 2), { unit: 33, scaler: -2 }),
        entry('1-0:14.7.0', uint(500, 2), { unit: 44, scaler: -1 }),
      ]),
      closeResponse(),
    ]),
  );
}
