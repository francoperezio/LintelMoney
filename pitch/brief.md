# Stocky · brief

## En una frase

Un mercado de préstamos en dólares sobre Cardano, donde una persona deja como garantía activos reales tokenizados (por ejemplo, fracciones de un departamento) y recibe dólares digitales sin tener que venderlos.

## El problema

Quien tiene parte de su patrimonio en un activo real tokenizado tiene valor, pero no tiene liquidez. Si necesita dólares hoy, su única salida es vender la participación, y eso implica encontrar comprador, aceptar el precio del momento y perder la renta futura del activo. Los bancos no toman esos tokens como garantía, y los mercados de préstamos que existen en cripto solo aceptan criptomonedas líquidas.

## La solución

El protocolo crea mercados de préstamo, uno por cada tipo de activo aceptado. Cada mercado tiene dos lados:

- Quien pone los dólares. Deposita una stablecoin en dólares de Cardano y cobra interés por prestarla.
- Quien pide prestado. Bloquea sus tokens como garantía y recibe dólares por una parte de su valor.

El préstamo se otorga hasta un porcentaje del valor de la garantía, en principio 70%. Por cada 100 dólares en tokens, el tomador recibe hasta 70. Mientras la deuda está abierta, los tokens quedan pignorados: siguen siendo del tomador, pero no los puede mover.

Si el tomador paga capital e interés, recupera sus tokens. Si no paga, o si la garantía deja de cubrir la deuda, se dispara una liquidación: los tokens se venden con descuento a un comprador habilitado, con ese dinero se cancela la deuda y quien puso los dólares cobra.

## Un ejemplo

John Doe tiene participaciones tokenizadas de un departamento, valuadas en 100.000 dólares. Quiere irse de vacaciones a Miami y no quiere vender.

1. Entra al mercado de ese activo y bloquea sus participaciones.
2. El protocolo le presta 70.000 dólares digitales.
3. Los convierte a dólares bancarios y viaja.
4. A la vuelta paga el préstamo con su interés y recupera las participaciones.

Si no paga, el protocolo remata sus participaciones, cancela la deuda con lo obtenido y John las pierde.

## Las piezas

| Pieza | Qué hace | Estado |
|---|---|---|
| Mercados de préstamo | Reciben los dólares, custodian la garantía, calculan cuánto se presta y ejecutan las liquidaciones | Lo construimos nosotros |
| Activo en garantía | Token que representa una fracción de un bien real, con titulares verificados | Pensado con tokens emitidos por Blockenfy |
| Dólar del préstamo | Stablecoin en dólares sobre Cardano | A elegir entre las que existen |
| Liquidez | Quienes depositan los dólares que se prestan | Origen a definir |
| Valuación | Precio de referencia del activo, que fija cuánto se puede prestar y cuándo se liquida | A definir |
| Liquidadores | Compradores verificados que adquieren la garantía cuando hay incumplimiento | A definir |

## Para quién

- Tomadores: personas o empresas con activos reales tokenizados que necesitan dólares por un tiempo y prefieren conservar el activo.
- Proveedores de liquidez: quienes tienen dólares digitales y buscan una tasa respaldada por una garantía real.
- Emisores de tokens: plataformas de tokenización, que suman una utilidad nueva a sus activos (sirven para tomar crédito).

## Lo que falta definir

- Repago. Las opciones sobre la mesa son pago único al vencimiento con posibilidad de renovar, cuotas, o que la renta del activo vaya cancelando la deuda.
- Tasa y plazo de cada mercado.
- En qué red vive la garantía. Blockenfy hoy emite en redes compatibles con Ethereum, y el préstamo se piensa en Cardano.
- Cómo se valúa un activo que no cotiza todos los días, y qué margen se deja antes de liquidar.
- Quién compra en una liquidación y con qué descuento.
- El marco legal de la garantía (prenda o fideicomiso de garantía) y de la oferta de préstamos.
