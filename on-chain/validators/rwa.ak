//// `rwa`: our CIP-113 module for the collateral token (`tXAU`, a test synthetic).
//// Three withdraw-zero scripts that the CIP-113 core calls: who may issue,
//// who may hold, and who may act on someone else's tokens (nobody).

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/settings/utils.{get_settings_datum}
use contracts_library/withdraw_zero.{accept_registration}
use stocky/types.{IssuerKyc}

/// Name of the NFT of every ContractsLibrary Settings instance we launch.
pub const settings_token_name = "settings"

/// Issuance logic: the issuer signed. Runs on registration, on registry-node
/// updates and on every mint and burn. `asset` names the synthetic: the CIP-113
/// policy derives from this script's hash, so one issuer gets one policy per
/// synthetic, and so one market per synthetic.
validator rwa_issuance(issuer: VerificationKeyHash, _asset: ByteArray) {
  withdraw(_redeemer: Data, _account: Credential, self: Transaction) {
    list.has(self.extra_signatories, issuer)
  }

  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    accept_registration(certificate)
  }

  else(_) {
    fail
  }
}

/// Transfer logic: every PLB output holding the token is owned by a credential
/// the issuer enabled. Senders are not checked, so a holder the issuer removed
/// can still send to an enabled one.
validator rwa_transfer(
  issuer_settings: PolicyId,
  plb: ScriptHash,
  token_policy: PolicyId,
) {
  withdraw(_redeemer: Data, _account: Credential, self: Transaction) {
    expect kyc: IssuerKyc = get_settings_datum(
      self,
      issuer_settings,
      settings_token_name,
    ).current
    list.all(
      self.outputs,
      fn(output) { output_allowed(output, plb, token_policy, kyc.holders) },
    )
  }

  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    accept_registration(certificate)
  }

  else(_) {
    fail
  }
}

/// Third-party logic: always fails. Nobody can seize or freeze the token.
validator rwa_third_party {
  withdraw(_redeemer: Data, _account: Credential, _self: Transaction) {
    fail
  }

  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    accept_registration(certificate)
  }

  else(_) {
    fail
  }
}

fn output_allowed(
  output: Output,
  plb: ScriptHash,
  token_policy: PolicyId,
  holders: List<Credential>,
) -> Bool {
  let holds_token = output.value
    |> assets.tokens(token_policy)
    |> dict.is_empty
    |> not
  if holds_token && output.address.payment_credential == Script(plb) {
    when output.address.stake_credential is {
      Some(Inline(owner)) -> list.has(holders, owner)
      _ -> False
    }
  } else {
    True
  }
}

fn not(b: Bool) -> Bool {
  !b
}

// ------------------------------------------------------------------ tests

const issuer = #"01010101010101010101010101010101010101010101010101010101"

const issuer_policy =
  #"02020202020202020202020202020202020202020202020202020202"

const plb_hash = #"03030303030303030303030303030303030303030303030303030303"

const token = #"04040404040404040404040404040404040404040404040404040404"

const other_policy = #"05050505050505050505050505050505050505050505050505050505"

const enabled_key = #"06060606060606060606060606060606060606060606060606060606"

const enabled_script =
  #"07070707070707070707070707070707070707070707070707070707"

const stranger = #"08080808080808080808080808080808080808080808080808080808"

fn settings_ref() -> Input {
  Input {
    output_reference: OutputReference { transaction_id: #"aa", output_index: 0 },
    output: Output {
      address: Address(Script(issuer_policy), None),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(issuer_policy, settings_token_name, 1),
      datum: InlineDatum(
        SettingsDatum {
          current: IssuerKyc {
            holders: [VerificationKey(enabled_key), Script(enabled_script)],
          },
          next: None,
          next_apply: None,
        },
      ),
      reference_script: None,
    },
  }
}

fn to_plb(owner: Credential, policy: PolicyId) -> Output {
  Output {
    address: Address(Script(plb_hash), Some(Inline(owner))),
    value: assets.from_lovelace(2_000_000) |> assets.add(policy, "tXAU", 10),
    datum: NoDatum,
    reference_script: None,
  }
}

fn transfer(outputs: List<Output>) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    reference_inputs: [settings_ref()],
    outputs,
    validity_range: interval.everything,
  }
}

test issuance_with_the_issuer_signature() {
  rwa_issuance.withdraw(
    issuer,
    "tXAU",
    Void,
    Script(#"00"),
    Transaction { ..transaction.placeholder, extra_signatories: [issuer] },
  )
}

test issuance_without_the_issuer_signature() fail {
  rwa_issuance.withdraw(
    issuer,
    "tXAU",
    Void,
    Script(#"00"),
    Transaction { ..transaction.placeholder, extra_signatories: [stranger] },
  )
}

test transfer_to_an_enabled_key() {
  rwa_transfer.withdraw(
    issuer_policy,
    plb_hash,
    token,
    Void,
    Script(#"00"),
    transfer([to_plb(VerificationKey(enabled_key), token)]),
  )
}

test transfer_to_an_enabled_script() {
  rwa_transfer.withdraw(
    issuer_policy,
    plb_hash,
    token,
    Void,
    Script(#"00"),
    transfer([to_plb(Script(enabled_script), token)]),
  )
}

test transfer_to_a_holder_not_in_the_list() fail {
  rwa_transfer.withdraw(
    issuer_policy,
    plb_hash,
    token,
    Void,
    Script(#"00"),
    transfer(
      [
        to_plb(VerificationKey(enabled_key), token),
        to_plb(VerificationKey(stranger), token),
      ],
    ),
  )
}

test transfer_without_the_issuer_settings() fail {
  rwa_transfer.withdraw(
    issuer_policy,
    plb_hash,
    token,
    Void,
    Script(#"00"),
    Transaction {
      ..transfer([to_plb(VerificationKey(enabled_key), token)]),
      reference_inputs: [],
    },
  )
}

test another_policy_at_the_plb_is_not_checked() {
  rwa_transfer.withdraw(
    issuer_policy,
    plb_hash,
    token,
    Void,
    Script(#"00"),
    transfer([to_plb(VerificationKey(stranger), other_policy)]),
  )
}

test third_party_always_fails() fail {
  rwa_third_party.withdraw(Void, Script(#"00"), transaction.placeholder)
}

test publish_accepts_registration() {
  rwa_third_party.publish(
    Void,
    RegisterCredential { credential: Script(#"00"), deposit: Never },
    transaction.placeholder,
  )
}

test publish_refuses_deregistration() fail {
  rwa_third_party.publish(
    Void,
    UnregisterCredential { credential: Script(#"00"), refund: Never },
    transaction.placeholder,
  )
}
