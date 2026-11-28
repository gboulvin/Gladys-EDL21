// -----------------------------------------------------------------------------
// Raw SML over TCP: the read head forwards the optical interface byte for byte
// (ser2net, Tasmota TCP serial bridge, Volkszähler / Hichi Wi-Fi heads, a USB
// read head shared by `ser2net` on another machine...). The meter pushes on its
// own, so the socket stays open and every complete frame is a reading.
// -----------------------------------------------------------------------------

import net from 'node:net';
import { createLogger } from '@gladysassistant/integration-sdk';
import { SmlStreamParser, extractReadings } from '../sml/parser.js';
import { toReadings } from '../sml/obis.js';

const logger = createLogger({ name: 'tcp-source' });

const CONNECT_TIMEOUT_MS = 10_000;
const MIN_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 60_000;

/**
 * @param {object} endpoint - parsed endpoint (see parseEndpoints)
 * @param {object} handlers - `{ onReadings, onError }`
 * @param {object} [options] - `{ idleTimeoutMs, connect }` (`connect` is
 *   injectable for the tests, `net.connect` by default)
 */
export function createTcpSource(endpoint, { onReadings, onError }, options = {}) {
  const connect = options.connect ?? net.connect;
  const idleTimeoutMs = options.idleTimeoutMs ?? 60_000;
  let socket = null;
  let stopped = true;
  let backoff = MIN_BACKOFF_MS;
  let retryTimer = null;

  const parser = new SmlStreamParser({
    onFrame(frame) {
      backoff = MIN_BACKOFF_MS;
      try {
        onReadings(toReadings(extractReadings(frame)));
      } catch (err) {
        onError(err);
      }
    },
    onError(err) {
      logger.debug(`${endpoint.id}: ${err.message}`);
      onError(err);
    },
  });

  function scheduleRetry() {
    if (stopped || retryTimer) {
      return;
    }
    const delay = backoff;
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      open();
    }, delay);
  }

  function open() {
    if (stopped) {
      return;
    }
    parser.reset();
    logger.info(`Connecting to ${endpoint.id}`);
    const current = connect({ host: endpoint.host.replace(/^\[|\]$/g, ''), port: endpoint.port });
    socket = current;
    current.setTimeout(CONNECT_TIMEOUT_MS);
    current.on('connect', () => {
      logger.info(`Connected to ${endpoint.id}`);
      // The meter pushes every few seconds: a silent socket is a dead one.
      current.setTimeout(idleTimeoutMs);
    });
    current.on('data', (chunk) => parser.push(chunk));
    current.on('timeout', () => {
      current.destroy(new Error(`No data from ${endpoint.id}`));
    });
    current.on('error', (err) => {
      logger.warn(`${endpoint.id}: ${err.message}`);
      onError(err);
    });
    current.on('close', () => {
      if (socket === current) {
        socket = null;
        scheduleRetry();
      }
    });
  }

  return {
    start() {
      if (!stopped) {
        return;
      }
      stopped = false;
      backoff = MIN_BACKOFF_MS;
      open();
    },
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      retryTimer = null;
      const current = socket;
      socket = null;
      current?.destroy();
    },
    // Close the session and open a fresh one right away.
    reconnect() {
      clearTimeout(retryTimer);
      retryTimer = null;
      backoff = MIN_BACKOFF_MS;
      const current = socket;
      socket = null;
      current?.destroy();
      open();
    },
  };
}
