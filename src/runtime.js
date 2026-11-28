// -----------------------------------------------------------------------------
// The meter runtime: one source per configured read head, the meters they
// reveal, and everything Gladys must hear about them.
//
//   read head --frames--> handleReadings --> store (identity, baselines)
//                                         --> discovery (new meter / feature)
//                                         --> states (throttled, changed only)
//                                         --> transports + scene triggers
//
// A watchdog marks a read head offline when no valid frame arrived for
// `offline_timeout` seconds. Everything is injectable (sources, clock, store)
// so the tests run without network nor timers.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { parseEndpoints } from './config.js';
import {
  FEATURES,
  STATE_HEARTBEAT_MS,
  buildDevice,
  buildStates,
  meterIds,
  meterName,
  transportEntry,
} from './devices.js';
import { todayTotals, updateBaseline } from './daily.js';
import { createTriggerEngine } from './triggers.js';
import { MESSAGES, joinMessages } from './i18n.js';
import { createTcpSource } from './meters/tcpSource.js';
import { createTasmotaSource } from './meters/tasmotaSource.js';

const logger = createLogger({ name: 'runtime' });

const WATCHDOG_INTERVAL_MS = 5_000;

/** Default source factory: raw SML over TCP, or a Tasmota read head. */
export function defaultSourceFactory(endpoint, handlers, config) {
  if (endpoint.type === 'tasmota') {
    return createTasmotaSource(endpoint, handlers, {
      intervalMs: config.publish_interval * 1000,
      password: config.tasmota_password,
    });
  }
  return createTcpSource(endpoint, handlers, { idleTimeoutMs: config.offline_timeout * 1000 });
}

/** Platform id of a meter that does not send its server id. */
export function fallbackPlatformId(endpoint) {
  return `ep-${endpoint.host}-${endpoint.port}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
}

/**
 * @param {object} options
 * @param {object} options.gladys - the SDK instance (or the fake Gladys)
 * @param {object} options.store - see src/store.js
 * @param {Function} [options.sourceFactory]
 * @param {Function} [options.now]
 * @param {Function} [options.onWidgetsChanged] - nudge the widgets
 */
export function createRuntime({
  gladys,
  store,
  sourceFactory = defaultSourceFactory,
  now = Date.now,
  onWidgetsChanged = () => {},
}) {
  let config = null;
  let endpoints = new Map(); // endpoint id -> { endpoint, source, platformId, online, ... }
  let invalidEntries = [];
  const live = new Map(); // platform id -> { values, lastPublishAt }
  const waiters = new Set();
  const triggers = createTriggerEngine(gladys);
  let watchdog = null;
  let startedAt = now();

  // --- Views -----------------------------------------------------------------

  function infoOf(platformId) {
    return store.meters[platformId];
  }

  function endpointOfMeter(platformId) {
    const info = infoOf(platformId);
    return info ? endpoints.get(info.endpointId) : undefined;
  }

  /** Everything scenes and widgets need to know about one meter. */
  function meterView(platformId) {
    const info = infoOf(platformId);
    if (!info) {
      return null;
    }
    const values = live.get(platformId)?.values ?? {};
    const state = endpointOfMeter(platformId);
    return {
      platformId,
      deviceId: meterIds(gladys, platformId).device,
      name: meterName(info),
      keys: info.keys,
      values,
      online: state?.platformId === platformId && state.online === true,
      lastFrameAt: state?.platformId === platformId ? state.lastFrameAt : null,
      today: todayTotals(store.baselines, platformId, values, now()),
      featureId: (key) =>
        info.keys.includes(key) ? meterIds(gladys, platformId).feature(key) : null,
    };
  }

  /** The meters of the configured read heads, in configuration order. */
  function meters() {
    const seen = new Set();
    const list = [];
    for (const state of endpoints.values()) {
      for (const [platformId, info] of Object.entries(store.meters)) {
        if (info.endpointId === state.endpoint.id && !seen.has(platformId)) {
          seen.add(platformId);
          list.push(meterView(platformId));
        }
      }
    }
    return list;
  }

  function findByDeviceId(deviceId) {
    return meters().find((meter) => meter.deviceId === deviceId) ?? null;
  }

  // --- Publications -----------------------------------------------------------

  function discoveredDevices() {
    return meters().map((meter) =>
      buildDevice(gladys, { ...infoOf(meter.platformId), platformId: meter.platformId }),
    );
  }

  async function publishDiscovery() {
    await gladys.publishDiscoveredDevices(discoveredDevices());
  }

  async function publishTransports() {
    const entries = meters().map((meter) => transportEntry(gladys, meter));
    if (entries.length > 0) {
      await gladys.publishTransports(entries);
    }
  }

  async function publishConnectionStatus() {
    if (endpoints.size === 0) {
      await gladys.setConnectionStatus(false, MESSAGES.noMeterConfigured);
      return;
    }
    const states = [...endpoints.values()];
    const offline = states.filter((state) => state.online === false).length;
    const messages = [];
    if (offline > 0) {
      messages.push(MESSAGES.metersOffline(offline, states.length));
    }
    if (invalidEntries.length > 0) {
      messages.push(MESSAGES.invalidEntries(invalidEntries.join(', ')));
    }
    await gladys.setConnectionStatus(
      offline === 0,
      messages.length > 0 ? joinMessages(messages, ' ') : undefined,
    );
  }

  async function safely(label, fn) {
    try {
      await fn();
    } catch (err) {
      logger.error(`${label} failed`, err);
    }
  }

  // --- Readings ---------------------------------------------------------------

  /**
   * One decoded reading from a read head. Exported for the tests: the
   * sources call it through their `onReadings` handler.
   */
  async function handleReadings(endpointId, readings) {
    const state = endpoints.get(endpointId);
    if (!state) {
      return;
    }
    const timestamp = now();
    const platformId = readings.serverId ?? fallbackPlatformId(state.endpoint);
    state.platformId = platformId;
    state.lastFrameAt = timestamp;
    state.frames += 1;
    state.lastError = null;

    // Identity and features: a new meter, or one that starts sending a new
    // value (extended data set unlocked), changes the discovery list.
    const known = infoOf(platformId);
    const keys = Object.keys(readings.values).filter((key) => FEATURES[key]);
    const info = {
      platformId,
      endpointId,
      label: state.endpoint.label,
      manufacturer: readings.manufacturer ?? known?.manufacturer ?? null,
      serial: readings.serial ?? known?.serial ?? null,
      keys: [...new Set([...(known?.keys ?? []), ...keys])],
    };
    const structureChanged =
      !known ||
      known.endpointId !== info.endpointId ||
      known.label !== info.label ||
      known.manufacturer !== info.manufacturer ||
      known.serial !== info.serial ||
      known.keys.length !== info.keys.length;
    if (structureChanged) {
      store.meters[platformId] = info;
      store.save();
      logger.info(`Meter ${platformId} on ${endpointId}: ${info.keys.join(', ') || 'no value'}`);
      await safely('Discovery publication', publishDiscovery);
    }

    const meterLive = live.get(platformId) ?? { values: {}, lastPublishAt: 0 };
    meterLive.values = { ...meterLive.values, ...readings.values };
    live.set(platformId, meterLive);

    if (updateBaseline(store.baselines, platformId, meterLive.values, timestamp)) {
      store.save();
    }

    if (state.online !== true) {
      const wasOffline = state.online === false;
      state.online = true;
      await safely('Transport publication', publishTransports);
      await safely('Connection status', publishConnectionStatus);
      if (wasOffline) {
        await triggers.onConnectionChanged(meterView(platformId), true);
      }
      onWidgetsChanged();
    } else if (structureChanged) {
      onWidgetsChanged();
    }

    if (timestamp - meterLive.lastPublishAt >= config.publish_interval * 1000) {
      meterLive.lastPublishAt = timestamp;
      const states = buildStates(gladys, platformId, readings.values);
      if (states.length > 0) {
        await safely('State publication', () =>
          gladys.publishChangedStates(states, { heartbeat: STATE_HEARTBEAT_MS }),
        );
      }
    }

    await triggers.onReadings(meterView(platformId), config);

    for (const waiter of waiters) {
      waiter(endpointId);
    }
  }

  function handleError(endpointId, err) {
    const state = endpoints.get(endpointId);
    if (state) {
      state.lastError = err.message;
    }
  }

  /** Mark the silent read heads offline. Exported for the tests. */
  async function checkTimeouts() {
    const timestamp = now();
    for (const state of endpoints.values()) {
      const reference = state.lastFrameAt ?? startedAt;
      if (state.online === false || timestamp - reference < config.offline_timeout * 1000) {
        continue;
      }
      const wasOnline = state.online === true;
      state.online = false;
      logger.warn(`${state.endpoint.id}: no valid SML data for ${config.offline_timeout} s`);
      await safely('Transport publication', publishTransports);
      await safely('Connection status', publishConnectionStatus);
      if (wasOnline && state.platformId && infoOf(state.platformId)) {
        await triggers.onConnectionChanged(meterView(state.platformId), false);
      }
      onWidgetsChanged();
    }
  }

  // --- Lifecycle --------------------------------------------------------------

  function stop() {
    clearInterval(watchdog);
    watchdog = null;
    for (const state of endpoints.values()) {
      try {
        state.source.stop();
      } catch (err) {
        logger.error(`Stopping ${state.endpoint.id} failed`, err);
      }
    }
    endpoints = new Map();
  }

  /** (Re)start every source from the configuration. */
  async function configure(nextConfig) {
    stop();
    config = nextConfig;
    startedAt = now();
    triggers.reset();
    const parsed = parseEndpoints(config.meters);
    invalidEntries = parsed.invalid;
    if (invalidEntries.length > 0) {
      logger.warn(`Ignored read head entries: ${invalidEntries.join(', ')}`);
    }
    for (const endpoint of parsed.endpoints) {
      const state = {
        endpoint,
        source: null,
        platformId: null,
        online: null,
        lastFrameAt: null,
        frames: 0,
        lastError: null,
      };
      endpoints.set(endpoint.id, state);
      // The meters already known on this read head keep their identity.
      for (const [platformId, info] of Object.entries(store.meters)) {
        if (info.endpointId === endpoint.id) {
          state.platformId = platformId;
        }
      }
      state.source = sourceFactory(
        endpoint,
        {
          onReadings: (readings) =>
            handleReadings(endpoint.id, readings).catch((err) =>
              logger.error(`Readings of ${endpoint.id} failed`, err),
            ),
          onError: (err) => handleError(endpoint.id, err),
        },
        config,
      );
    }
    await safely('Discovery publication', publishDiscovery);
    await safely('Transport publication', publishTransports);
    await safely('Connection status', publishConnectionStatus);
    for (const state of endpoints.values()) {
      Promise.resolve(state.source.start()).catch((err) =>
        logger.error(`Starting ${state.endpoint.id} failed`, err),
      );
    }
    watchdog = setInterval(() => {
      checkTimeouts().catch((err) => logger.error('Watchdog failed', err));
    }, WATCHDOG_INTERVAL_MS);
    watchdog.unref?.();
    onWidgetsChanged();
  }

  /** Re-open the session of a meter's read head. */
  async function reconnect(platformId) {
    const state = endpointOfMeter(platformId);
    if (!state) {
      return false;
    }
    logger.info(`Reconnecting ${state.endpoint.id}`);
    await state.source.reconnect();
    return true;
  }

  /** Re-open every read head session. */
  async function reconnectAll() {
    for (const state of endpoints.values()) {
      await state.source.reconnect();
    }
  }

  /** Resolve with true when the read head delivers a reading in time. */
  function waitForData(endpointId, timeoutMs) {
    return new Promise((resolve) => {
      const waiter = (id) => {
        if (id === endpointId) {
          done(true);
        }
      };
      const timer = setTimeout(() => done(false), timeoutMs);
      function done(result) {
        clearTimeout(timer);
        waiters.delete(waiter);
        resolve(result);
      }
      waiters.add(waiter);
    });
  }

  return {
    configure,
    stop,
    meters,
    meterView,
    findByDeviceId,
    discoveredDevices,
    publishDiscovery,
    publishTransports,
    publishConnectionStatus,
    reconnect,
    reconnectAll,
    waitForData,
    handleReadings,
    checkTimeouts,
    endpoints: () => [...endpoints.values()],
    get config() {
      return config;
    },
  };
}
