# Lintel app prototype: index

Source: [claude.ai artifact `Y6zwnDuK5HUdDhxNNZkwQv`](https://claude.ai/artifact/Y6zwnDuK5HUdDhxNNZkwQv), "Lintel · Prototipo de la app", version `1797122666-d75d`, read 2026-12-12. It is shared from another organization, and Franco is an invited editor. The file is one HTML page of about 1,500 lines with vanilla JS and no backend. Every number in it is simulated in the browser.

The UI copy is in Spanish (es-AR). Quoted labels below are left as they appear on screen.

---

## 1. What it is

It is a clickable prototype of **Lintel**, a mobile wallet that lends dollars against tokenized assets. The persona is **Rosa**, who holds tokenized gold, silver and Berkshire Hathaway B. She needs dollars without selling, so she locks one asset as collateral and borrows **USDrf** on a fixed installment plan.

A judge bar at the top switches between **4 views (roles)** and **2 devices (phone and desktop)**, which makes 8 combinations. All of them share one in-memory state, so an action in one role shows up in the others. For example, tokens the issuer sends appear in Rosa's balance, and Rosa's loan appears in the Lintel market and in the lender's pool.

| Role key | Tab label | Subtitle | Start screen | Who |
|---|---|---|---|---|
| `u` | Usuario | pide un préstamo | `u-inicio` | Rosa, the borrower |
| `p` | Prestador | pone los dólares | `p-inicio` | Liquidity provider who deposits USDrf per market |
| `l` | Lintel | maneja los mercados | `l-mercados` | Operator: opens markets, sets risk rules, watches lines |
| `t` | Tokenizadora | mide sus tokens | `t-panel` | Asset issuer: usage analytics, "ask your data", test token sends |

---

## 2. Page shell (outside the app)

### 2.1 Judge bar (`header.jbar`, sticky)
- Brand: a lintel symbol (one bronze bar over two posts) and the word **Lintel**.
- `Modo jurado · Ver la app como` followed by the **role switcher**, 4 pill buttons with icon, title and subtitle. Clicking one jumps to that role's start screen.
- **Device switcher**: `Celular` / `Escritorio`. It is hidden below 900px, and the page drops back to phone if the window shrinks under 900px while in desktop mode.

### 2.2 Info panel (`section#info`, next to the device)
- "Estás viendo la app como" followed by the role name and a role description.
- **"Probá esto"**: numbered shortcut steps that jump straight to a screen:
  - Usuario: 1 `u-simular` Simulá un préstamo y elegí la garantía · 2 `u-enviar` Mandá plata desde tu saldo o tu línea · 3 `u-actividad` Abrí un movimiento y mirá su comprobante
  - Prestador: 1 `p-depositar` Depositá en el mercado de oro · 2 `p-retirar` Retirá parte de tus dólares
  - Lintel: 1 `l-mercado` Mirá cómo están las líneas del oro · 2 `l-spy` Entendé por qué un mercado está frenado (alias that sets market = spy and opens `l-mercado`)
  - Tokenizadora: 1 `t-chat` Pedile un gráfico a tus datos · 2 `t-emitir` Mandale tokens de prueba a Rosa
- **Demo control, gold price** (Usuario and Lintel only): `Hoy` / `−30 %` / `−40 %`. It sets `S.caida`, which lowers **only the gold price**. The hint changes depending on whether Rosa has a gold loan, and shows the current gold price.
- Footer hint: "Cada pantalla muestra lo justo…": chain data (contract, LTV, oracle, tx id) lives in the collapsible sections and in receipts. It gets one extra line for the Tokenizadora, Lintel and Prestador views.

### 2.3 Device frames
- **Phone**: a 418×872 frame with a 390×844 screen, Dynamic Island, and a status bar showing 9:41 with signal, wifi and battery. It is scaled to fit the viewport height, with a minimum scale of 0.62.
- **Desktop**: a 1240×780 browser window with three traffic-light dots and a fake URL bar, `app.lintel.money/` + role prefix (`''`, `prestador/`, `admin/`, `emisor/`) + screen name without its role prefix. Below it sit a **sidebar** (240px) and a main pane. It is scaled to fit, with a minimum scale of 0.5. In desktop mode the info panel moves under the window as a 3-column grid.
- **≤470px viewport**: the phone frame is dropped and the app fills the screen (`100svh − 60px`). The status bar and island are hidden, and the role tabs collapse to text only.

### 2.4 Global UI behaviors
- **Signing overlay** for any on-chain action: a bottom sheet with a spinner, "Firmando con Lace / Revisá y aprobá en tu billetera". It lasts 1.1s, and then the action runs.
- **Toast**: a dark pill at the bottom that auto-hides after 2.6s. On desktop it sits bottom-right with a width of 400px.
- **Success screen (`ok`)**: a check icon with a pop animation, a title, a subtitle, and buttons. "Ver comprobante" always comes first, followed by the action's own buttons.
- **Receipt (`comp`)**: see §8.
- **Technical details** (`tec(id, rows, label)`): a collapsible "Ver detalles técnicos ▾" (or a custom label) that opens a key/value list. Open state lives in `S.tec` and resets on every navigation.
- Screen enter animation: fade and 12px slide (0.2s). All motion is off under `prefers-reduced-motion`.

---

## 3. Data model and math

### 3.1 Assets (`ACT`)
| id | Name | Token | Rosa holds (base) | Initial price USD | Market borrowed | Market pool (cupo) | Lines | Health [ok, aviso, venta] | Notes |
|---|---|---|---|---|---|---|---|---|---|
| `xau` | Oro | lXAU | 1 | 3,707.83 | 98,400 | 140,000 | 62 | [58, 3, 1] | The only price the demo control moves |
| `xag` | Plata | lXAG | 20 | 30 | 18,200 | 52,000 | 18 | [17, 1, 0] | |
| `brk` | Berkshire Hathaway B | lBRKB | 3 | 680 | 23,400 | 90,000 | 21 | [20, 1, 0] | **Frenado**: no oracle price for 3 h |

### 3.2 Constants
- `TNA = 8 %` nominal annual rate, so the monthly rate is `r = TNA/12`.
- `LTV0 = 50 %`: how much Rosa can borrow against collateral value.
- `AVISO = 70 %`: warning threshold. `VENTA = 80 %`: liquidation (sell) threshold, with a 5% discount.
- Wallet `addr_test1qz8f…r05a`. Line names: xau → Línea 0007, xag → Línea 0008, spy → Línea 0009.

### 3.3 Initial state (`S`)
- Rosa's balance is **USDrf 85.40**, and she has no debt in any line.
- Simulator defaults: 1,000 USDrf, 12 months, collateral = gold.
- Send defaults: 50 USDrf to Mamá, paid from the balance.
- Lender deposits: xau 30,000 · xag 12,000 · spy 8,000 (total 50,000). Market = xau, deposit 10,000, withdraw 5,000.
- Issuer: period 30d, mint xau × 1.
- Activity log: 3 "Recibiste …" token receipts dated 3 Dec 2026 (lXAU 1, lXAG 20, lBRKB 3) from "Tu tokenizadora".

### 3.4 Per-line derivation `L(a)`
```
P       = price (gold × (1 − caida%))
q       = base + extra (tokens received in the demo)
v       = q × P
deuda   = line debt;  bloq = locked qty (≤ q);  libre = q − bloq
restan  = max(1, plazo − pagadas)
ltv     = deuda / (bloq × P)
estado  = nada (no debt) | ok | aviso (ltv ≥ 70 %) | venta (ltv ≥ 80 %)
frenado = asset frenado OR estado ∈ {aviso, venta}
cuota   = French installment on deuda over restan months
tope    = frenado ? 0 : floor(libre × P × 50 % / 50) × 50     ← max new borrow, in steps of 50
```
`D()` sums totals across the 3 assets: value, debt, tope and installment.

- Initial topes: gold **1,850**, silver **300**, Berkshire **0** (frenado). Total "podés pedir hasta" is **USDrf 2,150**.
- Example: 1,000 USDrf over 12 months gives an installment of **86.99**, a total of 1,043.86, and interest of 43.86.
- Demo control with a max gold loan (1,850 over 12 months, which locks 0.998 lXAU): `Hoy` gives LTV 50% (Tranquila), `−30 %` gives LTV 71.4% (**En aviso**), and `−40 %` gives LTV 83.3% (**Venta**).

### 3.5 Market derivation `mercado(a)`
This takes the static market numbers and adds Rosa's line. Her debt is added to borrowed, her line adds 1 to the line count, and it adds 1 to the health bucket that matches her status. The pool (`cupo`) also includes what the lender deposited in the demo (`extraCupo`).

Lender APY = `8 % × (borrowed / pool) × 0.9`, because 10% of interest goes to the reserve. Initial values: gold ≈ 5.06%, silver ≈ 2.52%, Berkshire ≈ 1.87%.

### 3.6 Receipt ids
Each receipt gets `LN-` followed by a 6-digit sequence starting at `004101`.

---

## 4. View: Usuario (Rosa)

### 4.1 Phone
Bottom nav (4 tabs): **Inicio** `u-inicio` · **Préstamo** `u-prestamo` · **Activos** `u-activos` · **Actividad** `u-actividad`. Sub-screens use a back-arrow header instead of the nav.

**`u-inicio`: Home**
- Header "Hola, / Rosa" with an "R" avatar in bronze.
- **Risk banner** (only when a line is in aviso or venta), naming the first bad line:
  - Aviso (orange): "Tu garantía de oro está en aviso", with copy to add collateral or pay part of the loan.
  - Venta (red): "Se va a vender parte de tu garantía".
  - Button "Ver qué hacer" goes to `u-prestamo`.
- **Hero card** (dark green): "Tu saldo USDrf 85,40", then "Y podés pedir hasta USDrf {tope} con tus activos, sin venderlos."
  - If she has debt, a row reads "Debés USDrf X · Cuota {date}" and links to `u-prestamo`.
  - 4 actions: **Enviar** → `u-enviar` · **Recibir** → `u-recibir` · **Pedir** (primary, white) → `u-simular` · **Pagar** → `u-pagar` if she has debt, otherwise `u-prestamo`.
- **Tus activos**: 3 rows (chip Au/Ag/SP, name, quantity and token, USD value), with "Ver todo" linking to `u-activos`.
- **Movimientos**: the last 2 log entries, which open the receipt when tapped. "Ver todo" links to `u-actividad`.

**`u-recibir`: Receive**
- A decorative QR (seeded pseudo-random pattern with 3 finder eyes), "Tu dirección en Cardano" and the wallet address.
- "Copiar dirección" copies the address to the clipboard and shows a toast.
- Note: you can receive USDrf and asset tokens here, from the Cardano network only.
- Tech: Red Cardano Preprod · address · Acepta ADA, USDrf y tokens CIP-113.

**`u-simular`: Loan simulator**
- If the total tope is under 100, it shows the empty message "Hoy no te alcanza para un préstamo nuevo".
- **¿Qué dejás de garantía?** shows 3 asset cards (`elegir`), each reading "Hasta USDrf X".
  - A card with a tope under 100 is dimmed, with the reason: "Frenado, sin precio", "En aviso" or "Sin margen libre". Tapping it shows a toast explaining why.
  - If the selected asset can't be used, the screen switches to the first one that can.
- **¿Cuánto necesitás?** is a range slider from 100 to the selected asset's tope, in steps of 50. The value updates live without a full re-render.
- **¿En cuántos meses?** is a segmented control: 3 / 6 / 12 / 18 / 24.
- **Result**, which updates live:
  - "Pagás por mes USDrf X", Total a devolver, Intereses.
  - "Qué dejás de garantía": a **collateral drawing** (§9) and "Bloqueás N lTOKEN de {asset}. Sigue siendo tuyo…".
  - Tech: Tasa 8 % · Sistema cuota fija (francés) · LTV 50 % · oracle price · Mercado lTOKEN · USDrf 1 = 1 dólar · Adelantar pagos sin costo.
- Footer button "Continuar →" goes to `u-confirmar`.

**`u-confirmar`: Review the loan**
- "Recibís en tu saldo USDrf X · al instante".
- A list with Cuota por mes · Cantidad de cuotas · Primera cuota (next month, day capped at 28) · Total a devolver · Garantía.
- Lock note: the collateral sits in a contract and only moves with her signature.
- Tech: Acción **OpenLine** · Contrato Mercado lTOKEN (Aiken) · Bóveda en dirección CIP-113 · oracle price "hace 4 min" · ≈ 0,5 ADA · Firmás con Lace.
- Button "Confirmar y firmar" triggers action `pedir` (§7).

**`u-prestamo`: My loan(s)**
- With no debt, an empty state reads "Todavía no pediste nada · podés pedir hasta USDrf X", with a button "Simular préstamo".
- With debt:
  - Hero: "Debés USDrf X · Próxima cuota USDrf Y el {date}", with button "Pagar cuota" → `u-pagar`. The title is "Tus préstamos" when she has more than one.
  - **One block per line with debt** (`bloqueLinea`):
    - Title "Préstamo con {asset}" and a status chip (Tranquila / En aviso / Venta).
    - List: Debés · Cuota (te quedan N) · Garantía.
    - A **price drawing** (§9) showing today's price against the warning and sell prices.
    - Explanatory text for the status.
    - In aviso or venta, two buttons appear: **Sumar garantía** (`sumar`, disabled with "No te queda {asset} libre" when there is nothing free) and **Pagar una parte** (`pagaParte`, which opens `u-pagar` for that line with the installment option selected).
    - Collapsible "Ver plan de pagos": the next 3 due dates with amounts, then "Y N cuotas más hasta …" and the total still owed.
  - Tech: LTV 50 % al pedir · Aviso 70 % · Venta 80 % con 5 % descuento · Tasa 8 % · Interés solo sobre lo que debés · line names.

**`u-pagar`: Pay**
- With no debt, it shows "No debés nada".
- With more than one line, a segmented control asks "¿Qué préstamo pagás?" (Con oro / plata / Berkshire).
- Two radio options: **La cuota** (due date and amount) or **Todo lo que debés** ("Recuperás tu {asset}").
- "Sale de tu saldo" shows the balance, and "Te queda" shows either the remainder or "No alcanza".
- If the balance is short, an orange box reads "Te faltan USDrf X" with a button "Recibir dólares" → `u-recibir`, and the pay button is disabled. Otherwise a note reads "Si pagás antes, pagás menos interés."
- Tech: Acción **Repay** · Línea · Quién puede pagar: cualquiera · No necesita oráculo · ≈ 0,3 ADA.
- Button "Pagar USDrf X" triggers action `pagar`.

**`u-enviar`: Send money**
- Amount: a free text input (es-AR decimals) plus chips 50 / 100 / 250 / 500.
- **¿A quién?** offers 3 contacts: Mamá (M), Juan (J) and **Otra dirección** (+). Choosing Otra dirección shows an address input and focuses it.
- **¿De dónde sale?** offers two radio options:
  - **Tu saldo**: no debt, and shows the balance.
  - **Tu línea de crédito**: repaid in installments, and shows the total tope. It is dimmed with a toast if the tope is under 100.
- When the source is the credit line, two more sections appear:
  - **Con qué garantía**: asset cards, as in the simulator.
  - **Cómo lo devolvés**: if that line already has debt, the text explains that the installment goes from X to Y over the same N installments. Otherwise it shows a 3 / 6 / 12 month picker with the resulting installment and how much gets locked.
- Tech: Acción "Transferencia de USDrf" or **Spend** · Sale de "Tu billetera" or "Pool del mercado lTOKEN" · Para (address) · ≈ 0,3 ADA · Llega en unos 20 segundos.
- The button label is driven by validation: "Enviar USDrf X" / "Supera tu saldo" / "Supera lo que podés usar" / "Pegá la dirección" (for another address, it needs more than 8 characters) / "Elegí un monto".

**`u-activos`: My assets**
- "Valen en total USD X".
- One card per asset: a row with its value, and a **part-of-whole drawing**: "Tenés N" with "En garantía M" and "Libre K". Berkshire adds "Sin precio nuevo hace 3 h: por ahora no se puede usar de garantía."
- Note: the issuer mints the assets, and they stay Rosa's, only locked while a loan is open.
- Tech: the 3 prices (Berkshire "hace 3 h") · Fuente oráculo cada 1 hora · Tipo CIP-113 (programable) · wallet.

**`u-actividad`: Activity**
- The full log as rows (title, date, amount, colored green when positive). Tapping a row opens its receipt.

### 4.2 Desktop
- Sidebar:
  - Brand, then a primary button "**Pedir préstamo**" → `u-simular`.
  - Nav: Inicio · Préstamos · Activos · Movimientos.
  - Footer identity: R · Rosa · wallet.
  - Sub-screens highlight their parent: simular, confirmar and pagar highlight Préstamos; enviar and recibir highlight Inicio; ok and comp highlight the screen the flow came from.
- **`u-inicio`** (custom layout):
  - Title "Hola, Rosa", then the risk banner.
  - Row 1: the **balance hero** (48px amount and 4 actions) next to a **loan summary card**:
    - With debt: Debés X, next installment, a chip per line, and buttons "Pagar cuota" and "Ver préstamo".
    - Without debt: "Pedí dólares sin vender tus activos", the tope, and "Simular préstamo".
  - Row 2: an **assets table** (Activo / Cantidad / Precio / En garantía / Valor) next to the **last 4 movements**.
- **`u-prestamo`** (custom):
  - Hero row with "Debés en total" and buttons "Pagar cuota" and "Pedir más".
  - A card per line with 2 columns: the list (adds "Préstamo sobre garantía %"), the status text and the fix buttons on the left, and a 420px-wide price drawing on the right.
  - Below that, a **payment plan table** (Cuota n de N / Vence / Estado "Próxima" or "Pendiente" / Monto). It shows up to 6 rows, then "Y N cuotas más…" with the total.
  - The empty state is a large centered card.
- **`u-activos`** (custom): a total value card with the note, and **3 columns**, one card per asset, each with a 250px part drawing and the price per unit.
- **`u-actividad`** (custom): a **table** (Fecha / Movimiento / Monto / "Ver comprobante" link). Clicking a row or the link opens the receipt.
- **`u-simular`** (custom): 2 columns, with the form on the left (and the Continuar button inside it) and the result live on the right, with the drawing at 400px.
- **`u-recibir`, `u-confirmar`, `u-pagar`, `u-enviar`, `ok`, `comp`**: generic adapter (§6.1).

---

## 5. View: Prestador (lender)

### 5.1 Phone (no bottom nav)
**`p-inicio`: Tus depósitos**
- Avatar: pool icon.
- Hero: "Depositaste USDrf 50.000,00", "Ganaste **USDrf 182,40** este mes" (a hardcoded figure), and 2 actions: **Depositar** (primary) and **Retirar**.
- **Tus dólares por mercado**: a row per market (chip, name, "USDrf X" plus ", frenado" when it applies, and APY "% al año" in green). Tapping a row sets that market and opens `p-depositar`.
- Tech: Moneda USDrf · borrowers pay 8 % · reserve 10 % of interest · "Tu rendimiento = 8 % × % prestado × 0,9" · one pool per market.

**`p-depositar`: Deposit**
- ¿En qué mercado? is a segmented control (Oro / Plata / Berkshire Hathaway B). ¿Cuánto depositás? offers 1.000 / 10.000 / 50.000.
- Result card: "Ganarías por mes, más o menos USDrf X", calculated as `dep × APY / 12`, with "Hoy rinde Y % al año. Sube cuando se presta más."
- "Cómo está el pool de {asset}": a part drawing, Pool against Prestado and Libre, with "Retirás cuando quieras lo que esté libre".
- For the Berkshire market, an orange "Préstamos frenados" box: no oracle price for 3 h, and the money resumes lending once a price arrives.
- Tech: Líneas abiertas · **Préstamo máximo (LTV) 70 %** · Venta 80 % · Reserva 10 % · Acción **Deposit**.
- Button "Depositar USDrf X" triggers `depositar`.

**`p-retirar`: Withdraw**
- Market segmented control. The amount options are 1.000, 5.000 and **Todo** (= max). They are filtered to values ≤ max, where `max = min(my deposit, pool free)`.
- A list with Tenés en X · Libre en el pool hoy · Podés retirar hasta.
- Note: borrowed money returns to the pool as users pay.
- Tech: Acción **Withdraw** · Pool · ≈ 0,3 ADA.
- Button "Retirar USDrf X" triggers `retirar`. It is disabled when the amount is 0.

### 5.2 Desktop
- Sidebar: Mis depósitos · Depositar · Retirar. Footer: P · Prestador · Cuenta de liquidez.
- **`p-inicio`** (custom):
  - Hero with the 48px amount and 2 actions.
  - "**Cómo se reparten tus dólares**": a progress bar per market with its share %.
  - **Markets table**: Mercado (with a "Frenado" chip) / Tus dólares / Prestado del pool (bar and % of pool) / Rinde al año / two small buttons **Depositar** and **Retirar** that open that market's screen.
- `p-depositar` and `p-retirar` use the generic adapter.

---

## 6. View: Lintel (operator)

### 6.1 Generic desktop adapter (`aDesk`)
Screens without a custom desktop layout render the phone view at a drawing width of 600, then get re-packed:
- The header title becomes a page title (`dHead`), and the back button is kept.
- The body sits in a centered column 640px wide.
- The footer button becomes a right-aligned button row. A form footer (the chat input) is wrapped in a white card instead.
- The success screen becomes a centered 480px card with the buttons under it.

### 6.2 Phone
**`l-mercados`: Markets**
- Avatar: lintel icon (bronze on black).
- Hero: "Prestado en todos los mercados USDrf X", with "N líneas abiertas en 3 mercados. 1 frenado por falta de precio."
- A **market row** for each market: chip, name, "lTOKEN, USD price", a status chip (Al día / Frenado), a usage bar, "USDrf borrowed de pool" and "N líneas". Tapping a row opens `l-mercado`.
- Button "+ Abrir un mercado" shows a toast: choose the token, its price oracle and the risk rules. It is not built.

**`l-mercado`: One market** (title "Oro (lXAU)")
- Price card with a long status chip: "Precio al día" or "Sin precio hace 3 h".
- For the Berkshire market, a **frozen explainer**: an oracle publishes every hour, there has been none for 3 h (for example, the stock market is closed), so the contract stops new loans, withdrawals and sales, while payments continue. It unlocks automatically when a price arrives.
- "Cómo están las líneas": a **stacked bar** with 3 counts (tranquilas / en aviso / para vender), and "N líneas, USDrf X prestados de Y".
- "Líneas para mirar":
  - Rosa's line if she has one, with a colored LTV pill: bronze when ok, orange in aviso, red in venta.
  - For gold only, 3 hardcoded lines: …9kd1 Línea 0003 owes 4.200 at 61 %, …x2pa Línea 0011 owes 2.900 at 72 % (orange), …m7c0 Línea 0019 owes 3.100 at 81 % (red).
- Collapsible "Ver reglas del mercado": LTV 70 % · Venta 80 % con 5 % · Tasa 8 % · Reserva 10 % · Oráculo feed propio (testnet) cada 1 h · Si no llega precio: frena préstamos, retiros y ventas, los pagos siguen · Contrato: un validador Aiken por token.
- Button "Editar reglas" shows a toast: rule changes wait on-chain before they apply (a timelock). It is not built.

### 6.3 Desktop
- Sidebar: Mercados, then a "Por activo" section with Oro / Plata / Berkshire Hathaway B, each a direct link to `l-mercado`. Footer: L · Lintel · Administración.
- **`l-mercados`** (custom):
  - Title with an "+ Abrir un mercado" button.
  - Hero split into **4 KPIs**: Prestado · En los pools · Líneas abiertas · Mercados frenados.
  - **Table**: Mercado / Precio / Estado / Uso del pool (bar) / Líneas / Cómo están (mini stacked bar) / chevron. Clicking a row opens the market.
- **`l-mercado`** (custom):
  - Title with the long status chip in the header and a back button.
  - The frozen explainer, when it applies.
  - Left column: a KPI card (Precio, Prestado del pool de Y) and a health stacked bar.
  - Right column: a "Líneas para mirar" **table** (Quién / Debe / Sobre garantía pill), or "Ninguna línea cerca del aviso."
  - Collapsible rules section.

---

## 7. View: Tokenizadora (issuer)

### 7.1 Phone
**`t-panel`: Tus tokens en Lintel**
- Avatar: token icon on gold.
- "Hoy en garantía **18 %** de tus tokens" (hardcoded).
- Period segmented control: 7 días / 30 días / 90 días. It swaps the **line chart** series:
  - 7d: 17.1 → 18.0, +0.9 points, 21 new loans
  - 30d: 15.2 → 18.0, +2.8 points, 64 new loans
  - 90d: 11.0 → 18.0, +7 points, 158 new loans
- List: Cambio en el período · Préstamos nuevos · Tenedores con préstamo hoy **142** · Prestado contra tus tokens **USDrf 412.300**. Everything except the period figures is static.
- "**Preguntale a tus datos**" (dark card): a text input with a send button, plus 2 suggestion chips:
  - "Tokens en garantía por semana" (answer 0)
  - "¿Cuánto pidió cada tenedor este mes?" (answer 1)
- Row "Enviar tokens de prueba · Solo para la demo" → `t-emitir`.

**`t-chat`: Tus datos (chat)**
- The user's question appears as a bubble. Free text is sanitized, and if it matches `quien|quién|cuánto|cuanto|tenedor|monto` it gets answer 1, otherwise answer 0. Only 2 canned answers exist:
  - Answer 0: "Pasó de 13,5 % a 18 % en 8 semanas…", with a line chart of 8 weekly points.
  - Answer 1: "142 tenedores tienen préstamo. La mayoría eligió 12 cuotas.", with a **bar chart** of holders by amount borrowed (thousands of USD: 0–0,5 → 31 · 0,5–1 → 26 · 1–2 → 30 · 2–4 → 33 · 4–8 → 22). The first 3 bars are highlighted, with the caption "61 % pidió menos de USDrf 2.000".
- "Sumar a mi panel" shows a toast: "Listo, lo sumamos a tu panel." It is not built.
- Collapsible "¿De dónde salen estos datos?": chain reads (Cardano) · last 90 days · updates every block.
- The footer input asks another question.

**`t-emitir`: Send test tokens**
- Orange box: "Solo para la demo. En la vida real, Rosa compra sus tokens en la tokenizadora."
- Para: Rosa and her wallet. Token: lXAU / lXAG / lBRKB. Cantidad: 0,5 / 1 / 5.
- Tech: Transferencia CIP-113 · Requisito: Rosa habilitada por el emisor (**KYC**) · Cardano Preprod.
- Button "Enviar N lTOKEN a Rosa" triggers `emitir`.

### 7.2 Desktop
- Sidebar: Panel · Tus datos · Tokens de prueba. Footer: T · Tokenizadora · Cuenta emisora.
- **`t-panel`** (custom):
  - Title with an "Enviar tokens de prueba" button.
  - Left: a large card with the 18 % figure, the period control and a 500px-wide line chart.
  - Right: the stats list and the "Preguntale a tus datos" card.
- `t-chat` and `t-emitir` use the generic adapter.

---

## 8. Actions and state changes

Everything marked *sign* goes through the 1.1s Lace overlay. It then runs a mutation, builds a receipt and opens `ok`.

| Action | Where | What it changes | Receipt (rows · chain data) | Success screen |
|---|---|---|---|---|
| `pedir` (sign) | u-confirmar | Adds the amount to line debt and adds amount/0.5/price to locked. Balance increases by the amount. A new line sets `plazo = n`. An existing line resets `plazo = pagadas + n`. **Adds to the log.** | Garantía · Plan · Primera cuota · Total · Tu saldo · **OpenLine**, contract, line, vault CIP-113, oracle price, 0,5 ADA, tx `a91c…7d02` | "Listo, ya tenés USDrf X" → Ver mi préstamo |
| `enviar` (sign) | u-enviar | From the balance, it subtracts from the balance. From the line, it adds to debt and to locked (amount/0.5/price), and sets plazo if the line is new. **Adds to the log.** | Para · De · Salió de · Te queda or "Tu cuota queda en" · Transfer or **Spend**, tx `e40b…31c8` | "Enviaste USDrf X a {name}" → Volver al inicio |
| `pagar` (sign) | u-pagar | For one installment: `capital = installment − debt×r`, debt is reduced by capital, and `pagadas` goes up by 1. For a full payoff: debt and locked both go to 0 and the collateral is released. Balance is reduced by the amount. **Adds to the log.** | Préstamo · A capital · A interés · Ahora debés · Tu saldo · (Garantía liberada) · **Repay**, tx `77fa…0b9e` | "Pagaste USDrf X" → Volver al inicio |
| `sumar` (sign) | u-prestamo, in aviso or venta | Locks just enough free tokens to bring LTV back to 50%, capped by what is free. **Adds to the log.** | Préstamo · Garantía total · LTV · Estado · **AddCollateral**, tx `b6e2…4a19` | "Sumaste N lTOKEN de garantía", with copy depending on whether it is tranquil again |
| `depositar` (sign) | p-depositar | Lender deposit and market pool both go up by the amount. **Not added to Rosa's log.** | Mercado · Rinde hoy · Tenés en X · Total · **Deposit**, tx `5d21…ee40` | "Depositaste…" → Volver a mis depósitos |
| `retirar` (sign) | p-retirar | Lender deposit and market pool both go down by the amount. | Mercado · Te queda · Total · **Withdraw**, tx `0c7b…92d5` | "Retiraste…" |
| `emitir` (sign) | t-emitir | Rosa's holdings of that asset go up by the quantity, which raises her tope. **Adds a "Recibiste" receipt to Rosa's log.** | Para · Billetera · Token · CIP-113 transfer, KYC, tx `c3d9…a6f1` | "Le enviaste N lTOKEN a Rosa" → **Ver como Rosa** / Volver al panel |
| `pagaParte` | u-prestamo | Selects that line with the installment option and opens u-pagar | | |
| `comp` | any movement row | Opens the receipt, remembering where to go back to | | |
| `compartir` | receipt | Copies the receipt as plain text to the clipboard, with a toast | | |
| `copiarDir` | u-recibir | Copies the address, with a toast | | |
| `caida` | info panel | Sets the gold price drop to 0, 30 or 40% | | |
| `merc` | market rows and sidebar | Sets the market and navigates (`data-go2`) | | |
| `preg` / chat form submit | t-panel / t-chat | Picks the canned answer and opens t-chat | | |
| `toast` | Abrir un mercado, Editar reglas, Sumar a mi panel | Shows the message. These features do not exist. | | |
| Selectors | various | `meses`, `simA`, `envio`, `envioDe`, `envioA`, `envioPlazo`, `para`, `pagoOpc`, `pagaA`, `dep`, `ret`, `mercSel`, `periodo`, `mintTok`, `mintQty`, `tec` | | |

### Receipt screen (`comp`)
- A check badge, the type ("Recibiste tu préstamo", "Enviaste", …), a large amount and the date-time.
- The row list, plus "Número de operación LN-00xxxx".
- Collapsible "**Ver datos de la cadena**" with the chain data.
- Footer "Compartir comprobante". The back button returns to the origin screen (activity or the role's home).

Notes:
- Prestador receipts are only reachable from the success screen, because they are not stored in any log.
- Navigation resets the open technical sections and the toast, and scrolls to the top. Opening `l-mercado`, `p-depositar` or `p-retirar` from a "Probá esto" step resets the market to gold.

---

## 9. Drawings (inline SVG, "technical drawing with dimension lines")

| Function | Used in | What it shows |
|---|---|---|
| `dibGarantia(value, loan)` | Simulator result | Collateral value as a dimension line, then a band split into ok (green), aviso 70–80 % (orange) and venta >80 % (red). A dark fill shows the loan %, with guides at 70 % and 80 %. |
| `dibPrecio(line)` | Line block (phone) and line card (desktop) | A price axis with ticks. Dots mark the **sell price** (red), **warning price** (bronze) and **today** (colored by status). Dimension lines read "Aviso en X, −Y %" and "Venta en X, −Y %" (or "ya pasó"). Warning price = debt/(0.7×locked), sell price = debt/(0.8×locked). |
| `dibParte(total, part, …)` | Assets, lender pool | A part-of-whole bar with a dimension line on the part ("En garantía", "Prestado") and the rest labeled. Shows "Nada en garantía" when the part is 0. |
| `dibSerie(series, axes, unit)` | Issuer panel and chat answer 0 | An area/line chart with 3 gridlines and the last value labeled. |
| `dibBarras(values, labels)` | Chat answer 1 | A histogram with the first 3 bars highlighted and a dimension line underneath. |
| `apilada([ok, aviso, venta])` / `miniApil` | Lintel market / table | A stacked health bar with a 3-number legend. |
| `dibQR()` | Recibir | A decorative QR. It is not scannable. |

Drawing width is a global `W`. The phone uses 310, and desktop swaps it temporarily with `conW` (600, 500, 420, 400, 250).

---

## 10. Visual system

- Font: **Schibsted Grotesk** (400–800) with tabular numbers.
- Colors:
  - `--porton #1D4535` (primary dark green) · `--porton-osc #14322A` · `--bronce #B88A4A` (accent)
  - `--cal #EEF0EC` (app background) · `--fondo #DFE3DE` (page) · `--hierro #15191A` (ink) · `--mut #57605C` (muted text)
  - `--tinte #DCE6DF` (soft green) · `--linea #DDE2DD`
  - Warning `#8F4508`/`#F8E7D6` · Danger `#8A2A1E`/`#F4DCD7`
- Asset chips: Au on gold, Ag on grey, SP on blue.
- Spacing scale 4/8/12/16/24/32, side margin 20. Radii 24 (cards), 16 (buttons), 12.
- Buttons are 56px high, primary or `alt` (soft green) or `bl` (white on hero). Touch targets are at least 44px. Focus rings are bronze.
- Copy rule stated in the page: each screen shows only what is needed, and chain jargon (OpenLine, LTV, CIP-113, tx id) only appears in collapsible sections and receipts.

---

## 11. Against Stocky (for whoever ports it)

| Prototype | Stocky today (`spec/lending.md`, `AGENTS.md`) | Note |
|---|---|---|
| Lintel, assets lXAU / lXAG / lBRKB | lXAU on preprod, plus tXAG / tUSTB markets | lBRKB and its frozen-oracle story are new |
| One market per asset, one USDrf pool, a lender earns APY | Same: an isolated market per collateral token with a shared USDrf pool and a share token | Matches |
| OpenLine / Spend / Repay / AddCollateral / Deposit / Withdraw | `market.ak` actions with the same names: open, Spend, repay, deposit, withdraw | AddCollateral needs checking against the validator |
| **Fixed installments (French system, 3–24 months)** | Lines are **open-ended**: borrow-index interest, repay any time, close at zero debt | Divergence: the installment plan only exists in the UI |
| LTV 50 % to borrow, warning at 70 %, sell at 80 % with a 5 % discount | Rate and risk come from the market's Settings instance | The prototype also shows "Préstamo máximo (LTV) 70 %" in the market rules, which contradicts the 50 % the user sees |
| Allowances (holder plus limit per period, up to 8) | Core of Stocky (`Card`) | **Missing** in the prototype. "Enviar" from the line to Mamá/Juan is the closest equivalent, done as a one-off Spend. |
| A price frozen 3 h stops loans, withdrawals and liquidations, while repay keeps working | Charli3-format oracle mock | Behavior to confirm in the validator |
| KYC requirement for CIP-113 transfers | `rwa.ak` CIP-113 with KYC holders in Settings | Matches |
| "Preguntale a tus datos", issuer analytics | Not built | Canned answers only |
| Abrir mercado, Editar reglas (timelock) | The CLI does market setup | Toasts only |
