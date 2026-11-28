# EDL21

Esta integración lee los **contadores eléctricos inteligentes alemanes EDL21 /
eHZ** (EMH, EasyMeter, Iskra, Itron, Landis+Gyr, DZG, Holley, Logarex…) a
través de su interfaz óptica, en formato **SML** (Smart Message Language).
Funciona 100 % en local: sin nube y sin cuenta.

Un contador EDL21 es un instrumento de medida: no tiene nada que se pueda
accionar. Por eso la integración lo **lee** — índices de consumo y de
inyección, potencia de red, valores por fase — y construye sobre esas
lecturas disparadores de escena, acciones de escena y widgets del panel.

## Qué necesita

1. Un **cabezal de lectura infrarrojo** colocado sobre la interfaz óptica del
   contador (la ventana redonda con el LED infrarrojo, sujeto con un imán).
2. Una forma de que Gladys lo alcance **por su red**. Las integraciones de
   Gladys se ejecutan en un contenedor aislado y no pueden abrir un puerto
   USB, así que el cabezal debe ser accesible en la red local, de una de
   estas dos maneras:
   - **SML en bruto por TCP** (recomendado): el cabezal reenvía los bytes
     del contador sin cambios a un puerto TCP. Ejemplos: un cabezal Wi-Fi
     (Volkszähler, Hichi, bitShake) con puente serie TCP, Tasmota con
     `TCPStart 8888`, o un cabezal USB conectado a otra máquina y compartido
     con `ser2net` (`8888:raw:0:/dev/ttyUSB0:9600 8DATABITS NONE 1STOPBIT`);
   - **Tasmota con un script SML**: el cabezal decodifica el SML y la
     integración consulta su `Status 10` por HTTP.

## Configuración

1. Abra la pestaña **Configuración** de la integración.
2. Indique los **Cabezales de lectura**, separados por comas:
   - `192.168.1.50:8888` — SML en bruto por TCP;
   - `http://192.168.1.60` — cabezal Tasmota;
   - un nombre opcional antes de un signo igual: `Garage=192.168.1.50:8888`.
3. Ajustes opcionales:
   - **Contraseña web de Tasmota**, solo si su Tasmota protege su interfaz
     web;
   - **Intervalo de publicación** (10 s por defecto): tiempo mínimo entre dos
     lecturas enviadas a Gladys. Los valores sin cambios no se reenvían;
   - **Umbral de consumo alto** (3000 W por defecto, 0 para desactivar):
     usado por el disparador de escena «Umbral de consumo»;
   - **Desconectado tras** (60 s por defecto): un cabezal sin datos válidos
     durante ese tiempo se indica como desconectado.
4. Guarde y pulse **Probar los cabezales**: la integración espera una lectura
   de cada cabezal y muestra lo recibido.
5. Abra la pestaña **Descubrimiento** y añada su(s) contador(es).

## Dispositivos y funciones

Cada contador se convierte en un dispositivo, identificado por el identificador
de servidor que envía el contador (se conserva aunque cambie el cabezal o la
dirección IP). Solo los valores que el contador envía realmente se convierten
en funciones:

| Código OBIS      | Función                                | Unidad |
| ---------------- | -------------------------------------- | ------ |
| 1.8.0            | Índice de consumo de la red            | kWh    |
| 2.8.0            | Índice de inyección a la red           | kWh    |
| 1.8.1 / 1.8.2    | Índice tarifa 1 / 2                    | kWh    |
| 16.7.0           | Potencia de red (negativa = inyección) | W      |
| 36.7.0 / 56 / 76 | Potencia L1 / L2 / L3                  | W      |
| 32.7.0 / 52 / 72 | Tensión L1 / L2 / L3                   | V      |
| 31.7.0 / 51 / 71 | Corriente L1 / L2 / L3                 | A      |

> La mayoría de los contadores EDL21 solo envían el índice de consumo hasta
> que se desbloquea el **conjunto de datos ampliado**. Pida el **PIN** de 4
> cifras a su operador de medida (Messstellenbetreiber), introdúzcalo con una
> linterna sobre el sensor óptico y ponga `InF` en `On`. Los nuevos valores
> aparecen solos: en la pestaña Descubrimiento se muestra un botón
> **Actualizar**.

La conexión del cabezal aparece como una insignia **local** en el
dispositivo, o **inaccesible** cuando no llegan datos.

## Cabezales Tasmota

Tasmota nombra los valores según su script SML. La integración reconoce el
código OBIS en el nombre (`1_8_0`, `16_7_0`…) y las etiquetas habituales de
los ejemplos de Tasmota: `Total_in`, `Total_out`, `Power_curr`,
`Power_L1`…`L3`, `Volt_p1`…`p3`, `Amperage_p1`…`p3` y `Meter_Number` (el
identificador del contador). Nombre así los valores de su script para que se
tengan en cuenta.

## Acciones (pantalla de configuración)

- **Probar los cabezales** — espera hasta 15 s una lectura de cada cabezal y
  muestra el índice y la potencia recibidos.
- **Reconectar los cabezales** — reabre cada sesión (tras mover o reiniciar
  un cabezal).

## Escenas

La integración añade sus propias tarjetas al editor de escenas (Gladys 5.1 o
posterior).

Disparadores:

- **Flujo de energía invertido** — el contador pasó de consumir de la red a
  inyectar en ella, o al revés (una zona muerta de 20 W evita oscilaciones).
  Variables: `direction` (`import`/`export`), `power`, `meter_name`.
- **Umbral de consumo** — la potencia de red superó el umbral configurado
  (`above`) o volvió a bajar un 10 % por debajo (`below`). Variables: `state`,
  `power`, `threshold`, `meter_name`.
- **Conexión del cabezal cambiada** — un cabezal dejó de enviar datos
  (`offline`) o volvió a hacerlo (`online`). Variables: `status`,
  `meter_name`.

Acciones:

- **Leer un contador** — devuelve `online`, `power`, `import_kwh`,
  `export_kwh`, `today_import_kwh`, `today_export_kwh` y `meter_name`.
- **Leer todos los contadores** — devuelve la potencia total (`power`), los
  totales del día y cuántos contadores responden.
- **Reconectar un cabezal** — reabre la sesión del cabezal de un contador y
  devuelve `online`: si llegaron datos nuevos en menos de 10 s.

Para un simple umbral sobre un valor (tensión, potencia de una fase…), los
disparadores nativos de Gladys sobre las funciones también sirven.

## Panel

- **Contador eléctrico** — potencia de red e índices en directo, consumo e
  inyección del día, estado del cabezal, sentido del flujo y un botón
  **Reconectar**. Elija el contador en los ajustes del widget (si no, el
  primero).
- **Todos los contadores** — potencia total, totales del día y una línea por
  contador.

«Hoy» cuenta desde la medianoche local (zona horaria del contenedor), o desde
la primera lectura el día en que arranca la integración.

## Solución de problemas

- **Sin datos**: compruebe que el cabezal está bien colocado sobre la ventana
  óptica, que el puerto TCP responde (`nc 192.168.1.50 8888 | xxd` debe
  mostrar `1b1b 1b1b 0101 0101` cada pocos segundos) y que la velocidad es de
  9600 baudios 8N1.
- **Errores CRC** en los registros: el cabezal está mal alineado o expuesto a
  la luz ambiente.
- **Solo el índice de consumo**: desbloquee el conjunto de datos ampliado con
  el PIN (ver arriba).
- Consulte los registros de la integración desde la interfaz de Gladys con
  `LOG_LEVEL=debug` para ver todos los detalles.
