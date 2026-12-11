import { ada, dep, loadWallet, lovelaceOf, save, utxosOf } from "/Users/francoperez/repos/job/eventos/devex-hackathon/agentes/stocky/spike/lib";
const me = await loadWallet();
const now = lovelaceOf(await utxosOf(me.address));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const txs = Object.values(dep.txs) as any[];
const fees = txs.reduce((s, t) => s + BigInt(t.fee), 0n), deposits = txs.reduce((s, t) => s + BigInt(t.deposit ?? 0), 0n);
const start = BigInt(dep.startBalance);
dep.summary = { start: start.toString(), end: now.toString(), fees: fees.toString(), stakeDeposits: deposits.toString(), lockedInOutputs: (start - now - fees - deposits).toString() };
save();
console.log(txs.length, "txs | start", ada(start), "| now", ada(now), "| spent", ada(start - now), "| fees", ada(fees), "| deposits", ada(deposits), "| locked in script outputs", ada(start - now - fees - deposits));
process.exit(0);
