// -----------------------------------------------------------------------------
// User-facing texts, in the four languages of the Gladys UI. Gladys picks the
// user's language from these objects (English is the fallback).
// -----------------------------------------------------------------------------

export const MESSAGES = {
  noMeterConfigured: {
    en: 'No read head configured: fill in the "Read heads" field.',
    fr: 'Aucune tête de lecture configurée : renseignez le champ « Têtes de lecture ».',
    de: 'Kein Lesekopf konfiguriert: Füllen Sie das Feld „Leseköpfe“ aus.',
    es: 'No hay cabezal de lectura configurado: rellene el campo «Cabezales de lectura».',
  },
  invalidEntries: (entries) => ({
    en: `Ignored entries: ${entries}`,
    fr: `Entrées ignorées : ${entries}`,
    de: `Ignorierte Einträge: ${entries}`,
    es: `Entradas ignoradas: ${entries}`,
  }),
  metersOffline: (count, total) => ({
    en: `${count} of ${total} meter(s) not responding.`,
    fr: `${count} compteur(s) sur ${total} ne répondent pas.`,
    de: `${count} von ${total} Zähler(n) antworten nicht.`,
    es: `${count} de ${total} contador(es) no responden.`,
  }),
  initFailed: {
    en: 'Initialization failed, check the integration logs.',
    fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
    de: 'Initialisierung fehlgeschlagen, prüfen Sie die Protokolle der Integration.',
    es: 'La inicialización falló, consulte los registros de la integración.',
  },
  testNoData: (label) => ({
    en: `${label}: no data received.`,
    fr: `${label} : aucune donnée reçue.`,
    de: `${label}: keine Daten empfangen.`,
    es: `${label}: no se recibieron datos.`,
  }),
  testOk: (label, details) => ({
    en: `${label}: OK (${details}).`,
    fr: `${label} : OK (${details}).`,
    de: `${label}: OK (${details}).`,
    es: `${label}: OK (${details}).`,
  }),
  reconnecting: {
    en: 'Reconnecting to the read head…',
    fr: 'Reconnexion à la tête de lecture…',
    de: 'Verbindung zum Lesekopf wird neu aufgebaut…',
    es: 'Reconectando con el cabezal de lectura…',
  },
  unknownMeter: {
    en: 'Unknown meter.',
    fr: 'Compteur inconnu.',
    de: 'Unbekannter Zähler.',
    es: 'Contador desconocido.',
  },
};

/** Join the per-language texts of several messages, line by line. */
export function joinMessages(messages, separator = '\n') {
  const languages = ['en', 'fr', 'de', 'es'];
  return Object.fromEntries(
    languages.map((lang) => [lang, messages.map((m) => m[lang] ?? m.en).join(separator)]),
  );
}
