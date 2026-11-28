// -----------------------------------------------------------------------------
// Entry point of the EDL21 integration for Gladys Assistant.
//
// This file only wires the SDK to the meter runtime (src/runtime.js): handlers
// registered BEFORE connect(), (re)configuration on every (re)connection and
// configuration change, graceful shutdown. The SDK reads the environment
// injected by the Gladys supervisor (GLADYS_HOST_API_URL,
// GLADYS_INTEGRATION_TOKEN, GLADYS_INTEGRATION_SELECTOR) by itself.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './src/config.js';
import { createStore } from './src/store.js';
import { createRuntime } from './src/runtime.js';
import { ACTIONS } from './src/actions.js';
import { SCENE_ACTIONS } from './src/scenes.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';
import { MESSAGES } from './src/i18n.js';

const gladys = new GladysIntegration();
const store = createStore();
const runtime = createRuntime({
  gladys,
  store,
  onWidgetsChanged: () => refreshWidgets(gladys),
});

// --- Discovery: Gladys asks for the list of devices --------------------------
gladys.onScanRequest(async () => {
  logger.info('onScanRequest -> publishing the identified meters');
  await runtime.publishDiscovery();
});

// --- Commands: a meter has nothing to switch ---------------------------------
gladys.onSetValue(async (device) => {
  throw new Error(`${device.external_id} is a read-only meter`);
});

// --- Manifest actions (Configuration screen buttons) -------------------------
for (const [actionKey, handler] of Object.entries(ACTIONS)) {
  gladys.onAction(actionKey, (fields) => handler(gladys, { fields, runtime }));
}

// --- Scene actions -----------------------------------------------------------
// Scene TRIGGERS need no handler: the runtime fires them with
// publishSceneEvent (see src/triggers.js).
for (const [actionKey, handler] of Object.entries(SCENE_ACTIONS)) {
  gladys.onSceneAction(actionKey, (fields) => handler(gladys, { fields, runtime }));
}

// --- Dashboard widgets -------------------------------------------------------
for (const [widgetKey, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(widgetKey, (request) => widget.get(gladys, { ...request, runtime }));
  if (typeof widget.action === 'function') {
    gladys.onWidgetAction(widgetKey, (actionKey, params, { settings }) =>
      widget.action(gladys, { actionKey, params, settings, runtime }),
    );
  }
}

// --- Configuration updated by the user ---------------------------------------
gladys.onConfigUpdated(async (newConfig) => {
  logger.info('onConfigUpdated -> restarting the read heads');
  await runtime.configure(normalizeConfig(newConfig));
});

// --- Connection lifecycle ----------------------------------------------------
// The read heads keep streaming while the Gladys socket is down; on every
// (re)connection the configuration is re-read and everything re-published.
gladys.on('connected', async () => {
  try {
    await runtime.configure(normalizeConfig(await gladys.getConfig()));
  } catch (err) {
    logger.error('Post-connection initialization failed', err);
    await gladys.setConnectionStatus(false, MESSAGES.initFailed).catch(() => {});
  }
});

// --- Graceful shutdown -------------------------------------------------------
gladys.handleShutdown(async (signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  runtime.stop();
  await store.flush();
});

// --- Startup -----------------------------------------------------------------
logger.info('Starting the EDL21 integration...');
await store.load();
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
