"use client";

import Link from "next/link";
import { useState } from "react";

import { t } from "../../../lib/i18n";
import { useWallet } from "../../../lib/wallet";
import { useApp } from "../shell";
import { Sheet, StatusChip, Top, TxLink } from "../ui";

// Try it without a wallet: a throwaway preprod wallet in this browser. One prepared in advance is ready at once; with
// none left, a fresh one runs the steps below: ada from the operator, KYC and lXAU from the issuer, its own test USDrf. Every later screen signs with it, in the page.

type Step = { label: string; hint?: string; state: "todo" | "busy" | "done" | "error"; hash?: string; note?: string };
// English here; labels, hints and error notes go through t() at render.
const STEPS: Step[] = [
  { label: "Receive 30 test ada", hint: "Sent by Lintel, to pay the network fees.", state: "todo" },
  { label: "Receive 100 lXAU", hint: "The issuer adds your wallet to its KYC list and sends the gold. Up to five minutes: the list change waits a minute, then the chain confirms three transactions.", state: "todo" },
  { label: "Mint 100,000 test USDrf", hint: "Your demo wallet signs this one in the page.", state: "todo" },
];
const USDRF = 100_000n * 1_000_000n;

async function post(url: string, body: unknown): Promise<{ ok: boolean; status: number; json: { hash?: string; txs?: Record<string, string>; reason?: string } }> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
}

export default function Demo() {
  const wallet = useWallet();
  const app = useApp();
  const [steps, setSteps] = useState(STEPS);
  const [running, setRunning] = useState(false);
  const set = (i: number, s: Partial<Step>) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, ...s } : x)));
  const demo = wallet.kind === "demo" && wallet.status === "connected";

  async function run() {
    setRunning(true);
    setSteps((all) => all.map((x) => ({ ...x, note: undefined }))); // a retry starts without the last try's error
    try {
      const { walletKey } = await import("stocky-off-chain");
      const { address, keyHash } = await walletKey(wallet.api!);
      set(0, { state: "busy" });
      const fund = await post("/api/demo", { address });
      if (!fund.ok && fund.status !== 409) throw Object.assign(new Error(fund.json.reason ?? "Funding failed"), { step: 0 });
      set(0, { state: "done", hash: fund.json.hash });
      set(1, { state: "busy" });
      // Two visitors at once race for the issuer's list (502), or a slow chain runs past the function's time (504):
      // the route picks up a pending change, so asking again resumes it.
      let kyc = await post("/api/issuer", { keyHash });
      for (let i = 0; i < 2 && (kyc.status === 502 || kyc.status === 504); i++) kyc = await post("/api/issuer", { keyHash });
      if (!kyc.ok && kyc.status !== 409) throw Object.assign(new Error(kyc.json.reason ?? "The issuer could not enable the wallet"), { step: 1 });
      set(1, { state: "done", hash: kyc.json.txs?.["token-mint"] });
      set(2, { state: "busy" });
      const hash = await app.sign((s) => s.mintUsdrf(USDRF), () => {});
      set(2, { state: "done", hash });
      app.reload();
    } catch (cause) {
      const step = (cause as { step?: number }).step ?? 2;
      set(step, { state: "error", note: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setRunning(false);
    }
  }

  // USDrf comes last in both paths, so a wallet that holds it is set up.
  const stocked = wallet.holdings.some((h) => h.name === "USDrf");
  const ready = stocked || steps.every((s) => s.state === "done");
  return (
    <>
      <Top eyebrow="Preprod" title={t("Try Lintel without a wallet")} />
      <Sheet title={t("A demo wallet in this browser")}>
        <p className="l-p">{t("Lintel gives you a throwaway wallet on the Cardano test network, kept in this browser. It holds test funds with no value: never send real funds to it. Every screen then signs with it, with no extension to install. Exit it from the wallet menu.")}</p>
        {!demo ? (
          <button type="button" className="l-btn" disabled={wallet.status === "connecting"} onClick={() => void wallet.startDemo()}>{wallet.status === "connecting" ? t("Setting up…") : t("Create a demo wallet")}</button>
        ) : (
          <>
            {stocked && !running && steps.every((s) => s.state === "todo") ? <p className="l-p">{t("Your wallet holds test ada, gold, silver, Berkshire shares and USDrf, and the issuer already enabled it.")}</p> : <ol className="l-steps">
              {steps.map((s) => (
                <li key={s.label}>
                  <div className="l-between">
                    <b>{t(s.label)}</b>
                    <StatusChip tone={s.state === "done" ? "ok" : s.state === "busy" ? "warn" : s.state === "error" ? "bad" : "muted"}>{s.state === "done" ? t("Done") : s.state === "busy" ? t("Working…") : s.state === "error" ? t("Failed") : t("Next")}</StatusChip>
                  </div>
                  {s.hint && <p className="l-hint">{t(s.hint)}</p>}
                  {s.hash && <p className="l-hint"><TxLink hash={s.hash} /></p>}
                  {s.note && <p className="l-err" role="alert">{t(s.note)}</p>}
                </li>
              ))}
            </ol>}
            {ready ? (
              <p className="l-p">{t("Ready.")} <Link href="/app/user/borrow">{t("Borrow against your lXAU")}</Link> {t("or")} <Link href="/app/provider/deposit">{t("lend USDrf")}</Link>.</p>
            ) : (
              <button type="button" className="l-btn" disabled={running} onClick={() => void run()}>{running ? t("Setting up…") : t("Fund it and get test assets")}</button>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
