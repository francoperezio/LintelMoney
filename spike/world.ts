// Everything derivable offline: applied scripts, hashes, addresses.
import { applyScript, type CoreConfig, rewardAddressOf, scriptAddressOf, scriptHashOf } from "@contracts-library/meshjs";
import { mConStr0, mConStr1, withdrawal, type Data, type PlutusScript, type UTxO } from "@meshsdk/core";
import { issuanceMintCompiledCode } from "./cip113/blueprint";
import { applyCoreScripts } from "./cip113/scripts";
import { dep, hex, type Me, NETWORK_ID, provider, script } from "./lib";

export const NONCE = hex("stocky-spike-1");
export const TOKEN_NAME = hex("STKY-SPIKE");
export const unit = mConStr0([]);
export const addr = (h: string, stake?: { hash: string; isScript: boolean }) => scriptAddressOf(h, NETWORK_ID, stake);
export const reward = (h: string) => rewardAddressOf(h, NETWORK_ID);
export const w0 = (s: PlutusScript, data: Data | ((tx: never) => Data), label?: string) =>
  withdrawal.plutus({ script: s, redeemer: { data: data as never }, amount: 0n, label });

export function world(me: Me) {
  const probe = script("probe", [hex("stocky-spike-d1")]);
  const modIssuance = script("mod_issuance", [me.keyHash, NONCE]);
  const modTransfer = script("mod_transfer", [NONCE]);
  const modThirdParty = script("mod_third_party", [NONCE]);
  const market = script("market", [probe.hash, NONCE]);
  const config = dep.config as CoreConfig | undefined;
  const core = config ? applyCoreScripts(config) : undefined;
  const plb = core ? scriptHashOf(core.programmableLogicBase) : "";
  const issuanceMint = core ? applyScript(issuanceMintCompiledCode, [mConStr1([modIssuance.hash]), core.paramsPolicy]) : undefined;
  const policy = issuanceMint ? scriptHashOf(issuanceMint) : "";
  return {
    probe, modIssuance, modTransfer, modThirdParty, market, config, core: core!, plb, issuanceMint: issuanceMint!, policy,
    ownerPlb: addr(plb, { hash: me.keyHash, isScript: false }),
    loanAddr: addr(plb, { hash: market.hash, isScript: true }),
    poolAddr: addr(market.hash),
  };
}

export async function utxoWith(address: string, assetUnit: string): Promise<UTxO> {
  const found = (await provider.fetchAddressUTxOs(address)).find((u) => u.output.amount.some((a) => a.unit === assetUnit));
  if (!found) throw new Error(`no UTxO with ${assetUnit} at ${address}`);
  return found;
}
/** The three reference UTxOs every token transaction needs. */
export async function refs(w: ReturnType<typeof world>) {
  const c = w.core;
  return {
    params: await utxoWith(addr(c.paramsPolicy), c.paramsPolicy + hex("ProtocolParams")),
    origin: await utxoWith(addr(c.registryNodeCs), c.registryNodeCs),
    node: await utxoWith(addr(c.registryNodeCs), c.registryNodeCs + w.policy).catch(() => undefined),
  };
}
