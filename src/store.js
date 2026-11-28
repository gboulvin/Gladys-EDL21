// -----------------------------------------------------------------------------
// Persistent state, in /data (the only writable volume of the container):
//   - the meters already identified, so they are published to Gladys at
//     startup even before their read head answers;
//   - the daily baselines (the meter indexes at the first reading of the day),
//     from which the "today" consumption and feed-in are computed.
// -----------------------------------------------------------------------------

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'store' });

const SAVE_DELAY_MS = 2_000;

/**
 * @param {string|null} directory - where to keep `state.json`; null keeps the
 *   state in memory only (tests).
 */
export function createStore(directory = process.env.EDL21_DATA_DIR ?? '/data') {
  let state = { meters: {}, baselines: {} };
  let saveTimer = null;
  const file = directory ? path.join(directory, 'state.json') : null;

  async function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!file) {
      return;
    }
    try {
      await mkdir(directory, { recursive: true });
      const tmp = `${file}.tmp`;
      await writeFile(tmp, JSON.stringify(state));
      await rename(tmp, file);
    } catch (err) {
      logger.error('Could not save the state', err);
    }
  }

  return {
    async load() {
      if (!file) {
        return;
      }
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8'));
        state = {
          meters: parsed.meters && typeof parsed.meters === 'object' ? parsed.meters : {},
          baselines:
            parsed.baselines && typeof parsed.baselines === 'object' ? parsed.baselines : {},
        };
      } catch (err) {
        if (err.code !== 'ENOENT') {
          logger.warn(`Ignoring an unreadable state file: ${err.message}`);
        }
      }
    },
    get meters() {
      return state.meters;
    },
    get baselines() {
      return state.baselines;
    },
    // Debounced: readings arrive every few seconds.
    save() {
      if (!saveTimer) {
        saveTimer = setTimeout(flush, SAVE_DELAY_MS);
        saveTimer.unref?.();
      }
    },
    flush,
  };
}
