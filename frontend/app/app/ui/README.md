# Lintel UI primitives

Import from `app/app/ui` (index.tsx), drawings from `app/app/ui/drawings`. All presentational, no fetching; classes are `l-*` in `app/globals.css` (frozen in Phase 1). Wrap a screen in a fragment; `.l-main` centers children at 640px, add `className="l-wide"` to a child for 1100px.

- `Top({eyebrow?, title, avatar?, back?: href, right?})`: screen header; `back` makes the sub-screen header with a 44px round back link.
- `Hero({label?, children, actions?: {label, icon, href|onClick, primary?}[]})`: porton card, 4-up 72px tiles. `Amount({value, currency="USDrf", size?})` goes inside.
- `Sheet({title?, children, className?})`: white card. `ListRows({rows: [label, value][]})` (falsy rows skipped).
- `Row({chip?, name, sub?, value?, positive?, chevron?, href|onClick})`: list row as link, button or plain.
- `Segmented<T>({options: {value,label}[], value, onChange, label})`, `Chips<T>({options, value?, onPick, label})`.
- `OptionCard({selected, onSelect, title, sub?, right?, disabled?})`: radio card.
- `AssetPicker({items: {id, ticker, name, sub?, disabled?: reason}[], selected, onPick, onBlocked?(reason), label?})`.
- `StatusChip({tone: ok|warn|bad|muted, children})`, `AssetChip({ticker})` (Au/Ag/SP, else two letters; `assetMark(ticker)` gives the text), `Avatar({letter, color?})`.
- `Tech({label="Technical details", rows?, children?})`: collapsible. `Notice({tone: warn|bad, title?, children?, action?})`.
- `Receipt({type, amount, currency?, date, rows, chain})`, `Empty({title, children?, action?})`.
- `AmountInput({value: string, onChange(text), currency?, label, placeholder?})`: keeps digits, `.` and `,` only.
- Feedback (`ui/feedback.tsx`, re-exported): `Success({title, subtitle?, hash?, actions?: Action[]})`, `Actions({actions})` with `Action = {label, href?|onClick?, alt?}`, `useToast()(text)`, `SigningSheet({text?})`, `TxLink({hash, children?})`, `txUrl(hash)`.
- Kit (`ui/kit.tsx`, re-exported): `Mini({icon: name|node, label, value, href?})` inside `<div className="l-two">`; `StepTitle({step, of=4, children})`; `Progress({value 0–1, label})`; `Usage({value 0–1, label})`; `Gauge({ratio, warnAt, sellAt, next?, children?})` (ratios 0–1, `next` = after the action, children = big % under the arc) with `GaugeLegend({warnAt, sellAt})`; `Split({parts: {label, value, color}[], label})` with `assetColor(ticker)`; `BarPicker({options: {value, label, height 0–1}[], value, onPick, label})`; `Keypad({value, onChange, decimals?})` + `BigAmount({text, currency, hint?, error?})` (`keypadApply` is the pure reducer); `Knob()` inside a `role="switch"` button; `HealthBar({ok, warn, bad, mini?})`.
- Kit classes: `l-ficha` (36px round icon holder), `l-two`, `l-sheet lst` (list card of `Row`s), `l-sheet tbl` + `l-table` (desktop table, `.r` right, `.who` logo+name cell), `l-sech`, `l-day`, `l-between`, `l-grid2` + `l-gtile` (square tiles: `.arr` header, `small`, `b`), `l-kpi` (label + `b`), `l-dg2` / `l-dg2e` / `l-dg4` (grids from 900px of the app container; dg4 is 2-up on the phone), `l-foot` (final actions), `l-only-d` / `l-only-m` (show on desktop / phone only), `l-q` (question title).
- Buttons are plain classes: `l-btn` (56px porton), `l-btn alt` (tinte), `l-btn bl` (white), `l-btn sm` (44px); group with `l-btns`. Type: `l-h1`, `l-h2`, `l-p`, `l-label`, `l-hint`, `l-err`.
- Drawings take `width` plus numbers and render `role="img"` with an aria-label: `CollateralBand({value, loan, warnAt, sellAt, currency?})` (ratios 0–1), `PriceAxis({today, warn, sell, step?, label, tone?, currency?})`, `PartBar({total, part, totalLabel, partLabel, restLabel})`, `Series({values, axes:[start,end], unit})`, `Bars({values, labels, title, highlight?})`, `HealthStack({ok, warn, bad})`, `HealthStackMini({width?, ok, warn, bad})`.
- Shell (`app/app/shell.tsx`): `useApp()` → `{market, connected, networkId, block, reload, sign}`, `Sign({need?, label, summary?, problem?, build, market?})` (shows `SigningSheet` while Lace asks), `waitFor`, `DoneContext`, `MarketIx`, `Health({state})`, `Dots`, `Symbol`, `amount`, `percent`, `day`.
- Nav (`app/app/nav.ts`): `ROLES` per role (`tabs`, `cta?`, `section?`, `ident`); add new routes there. `roleOf(path)`, `activeHref(path, hrefs)` (longest prefix). Icons: `Icon({name, size?})` in `app/app/icons.tsx`.
- Copy: English, short; never "card" or "family"; the per-person monthly limit is an "allowance".
