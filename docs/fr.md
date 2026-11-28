# EDL21

Cette intégration lit les **compteurs électriques intelligents allemands
EDL21 / eHZ** (EMH, EasyMeter, Iskra, Itron, Landis+Gyr, DZG, Holley,
Logarex…) via leur interface optique, au format **SML** (Smart Message
Language). Elle fonctionne à 100 % en local : pas de cloud, pas de compte.

Un compteur EDL21 est un instrument de mesure : rien ne s'y commande.
L'intégration le **relève** donc — index de soutirage et d'injection,
puissance réseau, valeurs par phase — et construit sur ces relevés des
déclencheurs de scène, des actions de scène et des widgets de tableau de bord.

## Matériel nécessaire

1. Une **tête de lecture infrarouge** posée sur l'interface optique du
   compteur (la fenêtre ronde avec la LED infrarouge, tenue par un aimant).
2. Un moyen pour Gladys de la joindre **sur votre réseau**. Les intégrations
   Gladys tournent dans un conteneur isolé : elles ne peuvent pas ouvrir un
   port USB, la tête doit donc être joignable sur le réseau local, de l'une
   de ces deux façons :
   - **SML brut en TCP** (recommandé) : la tête relaie les octets du
     compteur tels quels sur un port TCP. Exemples : une tête Wi-Fi
     (Volkszähler, Hichi, bitShake) avec un pont série TCP, Tasmota avec
     `TCPStart 8888`, ou une tête USB branchée sur une autre machine et
     partagée avec `ser2net` (`8888:raw:0:/dev/ttyUSB0:9600 8DATABITS NONE 1STOPBIT`) ;
   - **Tasmota avec un script SML** : la tête décode elle-même le SML et
     l'intégration interroge son `Status 10` en HTTP.

## Configuration

1. Ouvrez l'onglet **Configuration** de l'intégration.
2. Renseignez les **Têtes de lecture**, séparées par des virgules :
   - `192.168.1.50:8888` — SML brut en TCP ;
   - `http://192.168.1.60` — tête Tasmota ;
   - un nom facultatif avant un signe égal : `Garage=192.168.1.50:8888`.
3. Réglages facultatifs :
   - **Mot de passe web Tasmota**, seulement si votre Tasmota protège son
     interface web ;
   - **Intervalle de publication** (10 s par défaut) : délai minimal entre
     deux relevés envoyés à Gladys. Les valeurs inchangées ne sont pas
     renvoyées ;
   - **Seuil de forte consommation** (3000 W par défaut, 0 pour désactiver) :
     utilisé par le déclencheur de scène « Seuil de consommation » ;
   - **Hors ligne après** (60 s par défaut) : une tête sans donnée valide
     pendant cette durée est signalée hors ligne.
4. Enregistrez, puis cliquez sur **Tester les têtes de lecture** :
   l'intégration attend un relevé de chaque tête et affiche ce qu'elle a reçu.
5. Ouvrez l'onglet **Découverte** et ajoutez votre ou vos compteurs.

## Appareils et fonctionnalités

Chaque compteur devient un appareil, identifié par l'identifiant serveur que
le compteur envoie (il survit à un changement de tête ou d'adresse IP).
Seules les valeurs réellement envoyées par le compteur deviennent des
fonctionnalités :

| Code OBIS        | Fonctionnalité                          | Unité |
| ---------------- | --------------------------------------- | ----- |
| 1.8.0            | Index de soutirage                      | kWh   |
| 2.8.0            | Index d'injection                       | kWh   |
| 1.8.1 / 1.8.2    | Index tarif 1 / 2                       | kWh   |
| 16.7.0           | Puissance réseau (négative = injection) | W     |
| 36.7.0 / 56 / 76 | Puissance L1 / L2 / L3                  | W     |
| 32.7.0 / 52 / 72 | Tension L1 / L2 / L3                    | V     |
| 31.7.0 / 51 / 71 | Courant L1 / L2 / L3                    | A     |

> La plupart des compteurs EDL21 n'envoient que l'index de soutirage tant que
> le **jeu de données étendu** n'est pas déverrouillé. Demandez le **code PIN**
> à 4 chiffres à votre gestionnaire de comptage (Messstellenbetreiber),
> saisissez-le avec une lampe de poche sur le capteur optique, puis passez
> `InF` sur `On`. Les nouvelles valeurs apparaissent d'elles-mêmes : un bouton
> **Mettre à jour** s'affiche dans l'onglet Découverte.

La connexion de la tête apparaît comme un badge **local** sur l'appareil, ou
**injoignable** quand aucune donnée n'arrive.

## Têtes Tasmota

Tasmota nomme les valeurs d'après votre script SML. L'intégration reconnaît
le code OBIS dans le nom (`1_8_0`, `16_7_0`…) et les libellés habituels des
exemples Tasmota : `Total_in`, `Total_out`, `Power_curr`, `Power_L1`…`L3`,
`Volt_p1`…`p3`, `Amperage_p1`…`p3` et `Meter_Number` (l'identifiant du
compteur). Nommez ainsi les valeurs de votre script pour qu'elles soient
reprises.

## Actions (écran de configuration)

- **Tester les têtes de lecture** — attend jusqu'à 15 s un relevé de chaque
  tête et affiche l'index et la puissance reçus.
- **Reconnecter les têtes de lecture** — rouvre chaque session (après avoir
  déplacé ou redémarré une tête).

## Scènes

L'intégration ajoute ses propres cartes à l'éditeur de scènes (Gladys 5.1 ou
plus récent).

Déclencheurs :

- **Sens du flux d'énergie inversé** — le compteur est passé du soutirage à
  l'injection, ou l'inverse (une zone morte de 20 W évite les va-et-vient).
  Variables : `direction` (`import`/`export`), `power`, `meter_name`.
- **Seuil de consommation** — la puissance réseau a dépassé le seuil configuré
  (`above`), ou est redescendue 10 % en dessous (`below`). Variables : `state`,
  `power`, `threshold`, `meter_name`.
- **Connexion de la tête modifiée** — une tête de lecture s'est tue
  (`offline`) ou est revenue (`online`). Variables : `status`, `meter_name`.

Actions :

- **Relever un compteur** — renvoie `online`, `power`, `import_kwh`,
  `export_kwh`, `today_import_kwh`, `today_export_kwh` et `meter_name`.
- **Relever tous les compteurs** — renvoie la puissance totale (`power`), les
  totaux du jour et le nombre de compteurs qui répondent.
- **Reconnecter une tête de lecture** — rouvre la session de la tête d'un
  compteur et renvoie `online` : si des données fraîches sont arrivées en
  moins de 10 s.

Pour un simple seuil sur une valeur (tension, puissance d'une phase…), les
déclencheurs natifs de Gladys sur les fonctionnalités fonctionnent aussi.

## Tableau de bord

- **Compteur électrique** — puissance réseau et index en direct, soutirage et
  injection du jour, état de la tête, sens du flux et bouton **Reconnecter**.
  Choisissez le compteur dans les réglages du widget (le premier sinon).
- **Tous les compteurs** — puissance totale, totaux du jour et une ligne par
  compteur.

« Aujourd'hui » compte depuis minuit heure locale (le fuseau du conteneur),
ou depuis le premier relevé le jour où l'intégration démarre.

## Dépannage

- **Aucune donnée** : vérifiez que la tête est bien posée sur la fenêtre
  optique, que le port TCP répond (`nc 192.168.1.50 8888 | xxd` doit afficher
  `1b1b 1b1b 0101 0101` toutes les quelques secondes) et que la vitesse est de
  9600 bauds 8N1.
- **Erreurs CRC** dans les logs : la tête est mal alignée ou exposée à la
  lumière ambiante.
- **Seulement l'index de soutirage** : déverrouillez le jeu de données étendu
  avec le PIN (voir plus haut).
- Consultez les logs de l'intégration depuis l'interface Gladys avec
  `LOG_LEVEL=debug` pour le détail complet.
