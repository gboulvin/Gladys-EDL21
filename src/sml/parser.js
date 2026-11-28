// -----------------------------------------------------------------------------
// SML (Smart Message Language) decoder, pure JavaScript, no dependency.
//
// EDL21 / eHZ meters push an SML file through their optical (D0) interface
// every 1 to 4 seconds, at 9600 baud 8N1. An infrared read head relays those
// bytes, unchanged, over a TCP socket (ser2net, Tasmota serial bridge,
// Volkszähler/Hichi Wi-Fi heads...). This module turns that byte stream into
// readings:
//
//   1b1b1b1b 01010101 <SML messages> 1b1b1b1b 1a <fill> <crc16>
//
// - `SmlStreamParser` cuts the stream into complete, CRC-checked frames;
// - `decodeSmlFile` decodes the TLV-encoded messages of a frame;
// - `extractReadings` keeps the GetListResponse value list (OBIS entries).
//
// Reference: BSI TR-03109-1 Annex "SML – Smart Message Language" v1.04.
// -----------------------------------------------------------------------------

const ESCAPE = Buffer.from([0x1b, 0x1b, 0x1b, 0x1b]);
const START = Buffer.from([0x1b, 0x1b, 0x1b, 0x1b, 0x01, 0x01, 0x01, 0x01]);

// Above this size, a buffer holding no complete frame is garbage: a real SML
// file is a few hundred bytes.
const MAX_BUFFER_BYTES = 16 * 1024;

// SML message body tags.
export const SML_MESSAGE_TYPES = {
  OPEN_RESPONSE: 0x0101,
  CLOSE_RESPONSE: 0x0201,
  GET_LIST_RESPONSE: 0x0701,
};

// Returned for the 0x00 "end of SML message" byte.
const END_OF_MESSAGE = Symbol('endOfSmlMessage');

/**
 * CRC-16/X-25 (reflected 0x1021, init 0xffff, xorout 0xffff), the checksum
 * of SML files.
 * @param {Buffer} buf
 * @returns {number}
 */
export function crc16x25(buf) {
  let crc = 0xffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
    }
  }
  return (crc ^ 0xffff) & 0xffff;
}

function isEscapeAt(buf, i) {
  return (
    i + 4 <= buf.length &&
    buf[i] === 0x1b &&
    buf[i + 1] === 0x1b &&
    buf[i + 2] === 0x1b &&
    buf[i + 3] === 0x1b
  );
}

/**
 * Check the CRC of a complete frame (start escape to CRC included). The CRC
 * covers every byte but the last two. Meters disagree on the byte order of
 * the CRC, so both are accepted.
 */
export function checkFrameCrc(frame) {
  const crc = crc16x25(frame.subarray(0, frame.length - 2));
  const little = frame[frame.length - 2] | (frame[frame.length - 1] << 8);
  const big = (frame[frame.length - 2] << 8) | frame[frame.length - 1];
  return crc === little || crc === big;
}

/**
 * Payload of a frame: the bytes between the start and end escape sequences,
 * with the escaped escape sequences restored and the fill bytes removed.
 */
export function framePayload(frame) {
  const fill = frame[frame.length - 3] & 0x03;
  const body = frame.subarray(START.length, frame.length - 8);
  const chunks = [];
  let i = 0;
  while (i < body.length) {
    if (isEscapeAt(body, i) && isEscapeAt(body, i + 4)) {
      chunks.push(ESCAPE);
      i += 8;
    } else {
      const next = Math.min(i + 4, body.length);
      chunks.push(body.subarray(i, next));
      i = next;
    }
  }
  const payload = Buffer.concat(chunks);
  return payload.subarray(0, payload.length - fill);
}

/**
 * Stream splitter: feed it the raw bytes as they arrive, it calls `onFrame`
 * with every complete frame whose CRC is valid and `onError` for the others.
 */
export class SmlStreamParser {
  constructor({ onFrame, onError = () => {} }) {
    this.onFrame = onFrame;
    this.onError = onError;
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : Buffer.from(chunk);
    for (;;) {
      const start = this.buffer.indexOf(START);
      if (start === -1) {
        // Keep the tail: it may hold the beginning of a start sequence.
        this.buffer = this.buffer.subarray(Math.max(0, this.buffer.length - (START.length - 1)));
        return;
      }
      if (start > 0) {
        this.buffer = this.buffer.subarray(start);
      }
      const end = this.findFrameEnd();
      if (end === -1) {
        if (this.buffer.length > MAX_BUFFER_BYTES) {
          this.onError(new Error('SML frame too long, resynchronizing'));
          this.buffer = this.buffer.subarray(START.length);
          continue;
        }
        return;
      }
      if (end === -2) {
        // Start sequence found inside the frame: the previous one was cut.
        this.onError(new Error('Truncated SML frame'));
        this.buffer = this.buffer.subarray(START.length);
        continue;
      }
      const frame = this.buffer.subarray(0, end);
      this.buffer = this.buffer.subarray(end);
      if (!checkFrameCrc(frame)) {
        this.onError(new Error('SML frame CRC mismatch'));
        continue;
      }
      this.onFrame(Buffer.from(frame));
    }
  }

  // Escape sequences are aligned on 4 bytes from the start of the frame.
  // Returns the length of the frame, -1 when incomplete, -2 when broken.
  findFrameEnd() {
    const buf = this.buffer;
    let i = START.length;
    while (i + 8 <= buf.length) {
      if (isEscapeAt(buf, i)) {
        if (buf[i + 4] === 0x1a) {
          return i + 8;
        }
        if (isEscapeAt(buf, i + 4)) {
          i += 8;
          continue;
        }
        if (buf[i + 4] === 0x01 && buf[i + 5] === 0x01) {
          return -2;
        }
      }
      i += 4;
    }
    return -1;
  }

  reset() {
    this.buffer = Buffer.alloc(0);
  }
}

/**
 * TLV decoder. Returns `{ value, offset }`:
 *   - octet string -> Buffer (null when empty: the "optional, not set" 0x01)
 *   - boolean      -> boolean
 *   - integer      -> number (BigInt-safe up to 64 bits)
 *   - list         -> array
 */
export function decodeTlv(buf, offset = 0) {
  if (offset >= buf.length) {
    throw new Error('SML: unexpected end of data');
  }
  const first = buf[offset];
  if (first === 0x00) {
    return { value: END_OF_MESSAGE, offset: offset + 1 };
  }
  const type = (first >> 4) & 0x07;
  let length = first & 0x0f;
  let tlBytes = 1;
  let more = (first & 0x80) !== 0;
  while (more) {
    const next = buf[offset + tlBytes];
    if (next === undefined) {
      throw new Error('SML: truncated TL field');
    }
    length = (length << 4) | (next & 0x0f);
    more = (next & 0x80) !== 0;
    tlBytes += 1;
  }

  if (type === 0x07) {
    let cursor = offset + tlBytes;
    const items = [];
    for (let i = 0; i < length; i += 1) {
      const item = decodeTlv(buf, cursor);
      items.push(item.value === END_OF_MESSAGE ? null : item.value);
      cursor = item.offset;
    }
    return { value: items, offset: cursor };
  }

  // For scalar types, the length counts the TL bytes themselves.
  const dataLength = length - tlBytes;
  const start = offset + tlBytes;
  const end = start + dataLength;
  if (dataLength < 0 || end > buf.length) {
    throw new Error('SML: invalid field length');
  }
  const data = buf.subarray(start, end);
  switch (type) {
    case 0x00:
      return { value: dataLength === 0 ? null : Buffer.from(data), offset: end };
    case 0x04:
      return { value: data[0] !== 0, offset: end };
    case 0x05:
      return { value: readInteger(data, true), offset: end };
    case 0x06:
      return { value: readInteger(data, false), offset: end };
    default:
      throw new Error(`SML: unknown field type 0x${type.toString(16)}`);
  }
}

function readInteger(data, signed) {
  if (data.length === 0) {
    return null;
  }
  let value = 0n;
  for (const byte of data) {
    value = (value << 8n) | BigInt(byte);
  }
  if (signed && data[0] & 0x80) {
    value -= 1n << BigInt(data.length * 8);
  }
  return Number(value);
}

/**
 * Decode every SML message of a frame payload.
 * @returns {{ type: number, body: unknown[] }[]}
 */
export function decodeSmlFile(payload) {
  const messages = [];
  let offset = 0;
  while (offset < payload.length) {
    // Fill bytes and stray end markers between messages.
    if (payload[offset] === 0x00) {
      offset += 1;
      continue;
    }
    const { value, offset: next } = decodeTlv(payload, offset);
    offset = next;
    // SML_Message: transactionId, groupNo, abortOnError, messageBody, crc16, endOfSmlMsg
    if (!Array.isArray(value) || value.length < 4 || !Array.isArray(value[3])) {
      continue;
    }
    const [type, body] = value[3];
    messages.push({ type, body });
  }
  return messages;
}

/**
 * OBIS code of a 6-byte object name, e.g. `1-0:1.8.0*255`.
 */
export function obisToString(objName) {
  if (!Buffer.isBuffer(objName) || objName.length !== 6) {
    return null;
  }
  const [a, b, c, d, e, f] = objName;
  return `${a}-${b}:${c}.${d}.${e}*${f}`;
}

/**
 * Readings of a frame: the entries of every GetListResponse.
 * @returns {{ serverId: string|null, entries: { obis: string, unit: number|null,
 *   scaler: number, value: number|Buffer|boolean|null }[] }}
 */
export function extractReadings(frame) {
  const messages = decodeSmlFile(framePayload(frame));
  let serverId = null;
  const entries = [];
  for (const { type, body } of messages) {
    if (type !== SML_MESSAGE_TYPES.GET_LIST_RESPONSE || !Array.isArray(body)) {
      continue;
    }
    // GetListResponse: clientId, serverId, listName, actSensorTime, valList, ...
    if (Buffer.isBuffer(body[1])) {
      serverId = body[1].toString('hex');
    }
    for (const entry of body[4] ?? []) {
      if (!Array.isArray(entry)) {
        continue;
      }
      // SML_ListEntry: objName, status, valTime, unit, scaler, value, signature
      const obis = obisToString(entry[0]);
      if (!obis) {
        continue;
      }
      entries.push({
        obis,
        unit: typeof entry[3] === 'number' ? entry[3] : null,
        scaler: typeof entry[4] === 'number' ? entry[4] : 0,
        value: entry[5] ?? null,
      });
    }
  }
  return { serverId, entries };
}
