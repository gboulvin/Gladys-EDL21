// -----------------------------------------------------------------------------
// Dashboard widgets (manifest `widgets`, Gladys 5.1+).
//
//   - meter_overview  one meter: live tiles bound to its features (they follow
//                     the published states, nothing to refresh), today's
//                     import/export, connection and flow direction, and a
//                     button that reconnects its read head;
//   - meters_summary  every meter at a glance: total power, today's totals and
//                     one card per meter.
//
// The content is declarative (`value`, `status`, `card-list`, `button`...):
// the core renders it with its own theme and picks the user's language among
// the `{ en, fr, de, es }` texts. test/widgets.test.js checks every content
// with `validateWidgetContent` (exported by the SDK).
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { DIRECTION_DEADBAND_W } from './triggers.js';
import { MESSAGES } from './i18n.js';

const logger = createLogger({ name: 'widgets' });

export const METER_OVERVIEW_WIDGET = 'meter_overview';
export const METERS_SUMMARY_WIDGET = 'meters_summary';

export const WIDGET_ACTIONS = { RECONNECT: 'reconnect' };

const LABELS = {
  power: { en: 'Grid power', fr: 'Puissance réseau', de: 'Netzleistung', es: 'Potencia de red' },
  totalPower: {
    en: 'Total power',
    fr: 'Puissance totale',
    de: 'Gesamtleistung',
    es: 'Potencia total',
  },
  importIndex: {
    en: 'Import index',
    fr: 'Index soutirage',
    de: 'Zählerstand Bezug',
    es: 'Índice consumo',
  },
  exportIndex: {
    en: 'Export index',
    fr: 'Index injection',
    de: 'Zählerstand Einspeisung',
    es: 'Índice inyección',
  },
  todayImport: {
    en: 'Imported today',
    fr: "Soutiré aujourd'hui",
    de: 'Bezug heute',
    es: 'Consumido hoy',
  },
  todayExport: {
    en: 'Exported today',
    fr: "Injecté aujourd'hui",
    de: 'Einspeisung heute',
    es: 'Inyectado hoy',
  },
  connection: { en: 'Read head', fr: 'Tête de lecture', de: 'Lesekopf', es: 'Cabezal de lectura' },
  direction: {
    en: 'Energy flow',
    fr: "Flux d'énergie",
    de: 'Energiefluss',
    es: 'Flujo de energía',
  },
  reconnect: { en: 'Reconnect', fr: 'Reconnecter', de: 'Neu verbinden', es: 'Reconectar' },
};

const STATUS = {
  online: {
    value: { en: 'Online', fr: 'Connectée', de: 'Verbunden', es: 'Conectado' },
    color: WIDGET_COLORS.SUCCESS,
  },
  offline: {
    value: { en: 'No data', fr: 'Aucune donnée', de: 'Keine Daten', es: 'Sin datos' },
    color: WIDGET_COLORS.DANGER,
  },
  import: {
    value: {
      en: 'Drawing from the grid',
      fr: 'Soutirage du réseau',
      de: 'Bezug aus dem Netz',
      es: 'Consumo de la red',
    },
    color: WIDGET_COLORS.WARNING,
  },
  export: {
    value: {
      en: 'Feeding into the grid',
      fr: 'Injection sur le réseau',
      de: 'Einspeisung ins Netz',
      es: 'Inyección a la red',
    },
    color: WIDGET_COLORS.SUCCESS,
  },
  idle: {
    value: { en: 'Balanced', fr: 'Équilibré', de: 'Ausgeglichen', es: 'Equilibrado' },
    color: WIDGET_COLORS.NEUTRAL,
  },
};

const NO_METER = {
  en: 'No meter detected yet. Check the read heads in the configuration of the EDL21 integration.',
  fr: "Aucun compteur détecté pour l'instant. Vérifiez les têtes de lecture dans la configuration de l'intégration EDL21.",
  de: 'Noch kein Zähler erkannt. Prüfen Sie die Leseköpfe in der Konfiguration der EDL21-Integration.',
  es: 'Aún no se ha detectado ningún contador. Compruebe los cabezales de lectura en la configuración de la integración EDL21.',
};

const BADGES = {
  online: {
    text: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
    color: 'success',
  },
  offline: {
    text: { en: 'No data', fr: 'Sans données', de: 'Keine Daten', es: 'Sin datos' },
    color: 'danger',
  },
};

function directionStatus(power) {
  if (typeof power !== 'number') {
    return null;
  }
  if (power > DIRECTION_DEADBAND_W) {
    return STATUS.import;
  }
  if (power < -DIRECTION_DEADBAND_W) {
    return STATUS.export;
  }
  return STATUS.idle;
}

const kwh = (value) => (typeof value === 'number' ? Math.round(value * 100) / 100 : 0);

function liveTile(meter, key, label, icon) {
  const featureId = meter.featureId(key);
  return featureId ? { type: 'value', label, icon, device_feature: featureId } : null;
}

function overviewContent(meter) {
  const direction = directionStatus(meter.values.power_w);
  const hasExport = meter.keys.includes('export_kwh');
  const tiles = [
    liveTile(meter, 'power_w', LABELS.power, 'zap'),
    liveTile(meter, 'import_kwh', LABELS.importIndex, 'download'),
    hasExport ? liveTile(meter, 'export_kwh', LABELS.exportIndex, 'upload') : null,
    {
      type: 'value',
      label: LABELS.todayImport,
      icon: 'arrow-down',
      value: kwh(meter.today.import_kwh),
      unit: 'kWh',
    },
    hasExport
      ? {
          type: 'value',
          label: LABELS.todayExport,
          icon: 'arrow-up',
          value: kwh(meter.today.export_kwh),
          unit: 'kWh',
        }
      : null,
  ].filter(Boolean);
  const status = {
    type: 'status',
    items: [
      {
        label: LABELS.connection,
        icon: 'wifi',
        ...(meter.online ? STATUS.online : STATUS.offline),
      },
      direction ? { label: LABELS.direction, icon: 'repeat', ...direction } : null,
    ].filter(Boolean),
  };
  return [
    { type: 'text', variant: 'heading', text: meter.name.slice(0, 40) },
    ...tiles,
    status,
    {
      type: 'button',
      label: LABELS.reconnect,
      icon: 'refresh-cw',
      style: 'secondary',
      action: { key: WIDGET_ACTIONS.RECONNECT, params: { device: meter.deviceId } },
    },
  ];
}

function round(value, decimals) {
  return Math.round(value * 10 ** decimals) / 10 ** decimals;
}

function summaryContent(meters) {
  const sum = (pick) =>
    meters.reduce((total, meter) => total + (typeof pick(meter) === 'number' ? pick(meter) : 0), 0);
  return [
    {
      type: 'value',
      label: LABELS.totalPower,
      icon: 'zap',
      value: round(
        sum((meter) => meter.values.power_w),
        0,
      ),
      unit: 'W',
    },
    {
      type: 'value',
      label: LABELS.todayImport,
      icon: 'arrow-down',
      value: round(
        sum((meter) => meter.today.import_kwh),
        2,
      ),
      unit: 'kWh',
    },
    {
      type: 'value',
      label: LABELS.todayExport,
      icon: 'arrow-up',
      value: round(
        sum((meter) => meter.today.export_kwh),
        2,
      ),
      unit: 'kWh',
    },
    {
      type: 'card-list',
      display: 'list',
      items: meters.slice(0, 12).map((meter) => {
        const parts = [];
        if (typeof meter.values.power_w === 'number') {
          parts.push(`${Math.round(meter.values.power_w)} W`);
        }
        if (typeof meter.values.import_kwh === 'number') {
          parts.push(`${round(meter.values.import_kwh, 1)} kWh`);
        }
        return {
          title: meter.name.slice(0, 60),
          ...(parts.length > 0 ? { subtitle: parts.join(' · ').slice(0, 60) } : {}),
          badge: meter.online ? BADGES.online : BADGES.offline,
        };
      }),
    },
  ];
}

const emptyContent = () => ({
  ttl_seconds: 60,
  components: [{ type: 'text', variant: 'body', text: NO_METER }],
});

async function reconnectAction(runtime, params) {
  const meter = runtime.findByDeviceId(params.device);
  if (!meter) {
    throw new Error(MESSAGES.unknownMeter.en);
  }
  await runtime.reconnect(meter.platformId);
  return MESSAGES.reconnecting;
}

export const WIDGETS = {
  [METER_OVERVIEW_WIDGET]: {
    // `settings.device` (a `"source": "devices"` select) picks the meter;
    // left empty, the first configured meter is shown.
    async get(_gladys, { settings = {}, runtime }) {
      logger.debug(`onWidgetGet <- ${METER_OVERVIEW_WIDGET}`);
      const meters = runtime.meters();
      const meter =
        (settings.device && meters.find((m) => m.deviceId === settings.device)) || meters[0];
      if (!meter) {
        return emptyContent();
      }
      // The live tiles follow the states by themselves; the TTL only renews
      // the "today" tiles and the status rows.
      return { ttl_seconds: 60, components: overviewContent(meter) };
    },
    async action(_gladys, { actionKey, params, runtime }) {
      logger.info(`onWidgetAction <- ${METER_OVERVIEW_WIDGET}.${actionKey}`);
      if (actionKey === WIDGET_ACTIONS.RECONNECT) {
        return reconnectAction(runtime, params);
      }
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },

  [METERS_SUMMARY_WIDGET]: {
    async get(_gladys, { runtime }) {
      logger.debug(`onWidgetGet <- ${METERS_SUMMARY_WIDGET}`);
      const meters = runtime.meters();
      if (meters.length === 0) {
        return emptyContent();
      }
      return { ttl_seconds: 30, components: summaryContent(meters) };
    },
  },
};

/**
 * Ask the core to re-pull every widget now (a meter appeared, went silent or
 * came back). Fire-and-forget, rate-limited core-side to 1 per 10 s.
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
