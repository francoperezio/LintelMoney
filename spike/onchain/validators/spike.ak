//// Spike validators: the least that answers the three questions. Throwaway.

use aiken/cbor
use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{VerificationKeyHash, blake2b_256}
use cardano/address.{Address, Credential, Inline, Script}
use cardano/assets.{PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use contracts_library/settings/utils.{get_settings_datum}
use contracts_library/withdraw_zero.{accept_registration}

/// Anyone can mint. Stands in for the two Settings NFTs and the Koios probe.
validator probe(_nonce: ByteArray) {
  mint(_r: Data, _p: PolicyId, _tx: Transaction) {
    True
  }

  else(_) {
    fail
  }
}

// ------------------------------------------------------ CIP-113 test module

/// Issuance logic: the issuer signed.
validator mod_issuance(issuer: VerificationKeyHash, _nonce: ByteArray) {
  withdraw(_r: Data, _account: Credential, self: Transaction) {
    list.has(self.extra_signatories, issuer)
  }

  publish(_r: Data, c: Certificate, _tx: Transaction) {
    accept_registration(c)
  }

  else(_) {
    fail
  }
}

/// Transfer logic: accepts everything.
validator mod_transfer(_nonce: ByteArray) {
  withdraw(_r: Data, _account: Credential, _tx: Transaction) {
    True
  }

  publish(_r: Data, c: Certificate, _tx: Transaction) {
    accept_registration(c)
  }

  else(_) {
    fail
  }
}

/// Third-party logic: always fails.
validator mod_third_party(_nonce: ByteArray) {
  withdraw(_r: Data, _account: Credential, _tx: Transaction) {
    fail
  }

  publish(_r: Data, c: Certificate, _tx: Transaction) {
    accept_registration(c)
  }

  else(_) {
    fail
  }
}

// ------------------------------------------------------------------ market

pub type MarketSettings {
  max_ltv_bps: Int,
  rate_bps_year: Int,
  fee_bps: Int,
  liquidation_discount_bps: Int,
  grace_ms: Int,
  max_term_ms: Int,
  liquidators: List<VerificationKeyHash>,
}

pub type IssuerAttestation {
  holders: List<Credential>,
  price_num: Int,
  price_den: Int,
  valuation_ref: ByteArray,
  price_valid_until: Int,
}

pub type Action {
  /// Question 2: mint or burn the mark, nothing else.
  Mark
  /// Question 3: the reads and checks a real Borrow would at least do.
  Borrow { pool_out_ix: Int, loan_out_ix: Int }
}

validator market(settings_policy: PolicyId, _nonce: ByteArray) {
  withdraw(redeemer: Action, account: Credential, self: Transaction) {
    expect Script(own) = account
    // Under the own policy: exactly one mark, minted or burned. A minted mark
    // is named after the first input, so it is unique.
    expect [Pair(name, qty)] =
      self.mint |> assets.tokens(own) |> dict.to_pairs
    expect Some(first) = list.head(self.inputs)
    let mark_ok =
      qty == -1 || qty == 1 && name == blake2b_256(
        cbor.serialise(first.output_reference),
      )
    when redeemer is {
      Mark -> mark_ok
      Borrow { pool_out_ix, loan_out_ix } -> {
        expect ms: MarketSettings =
          get_settings_datum(self, settings_policy, "market").current
        expect att: IssuerAttestation =
          get_settings_datum(self, settings_policy, "issuer").current
        let pool_address = Address(account, None)
        expect Some(pool_in) =
          list.find(self.inputs, fn(i) { i.output.address == pool_address })
        expect Some(pool_out) = list.at(self.outputs, pool_out_ix)
        expect Some(loan_out) = list.at(self.outputs, loan_out_ix)
        expect InlineDatum(_) = loan_out.datum
        and {
          mark_ok,
          ms.max_ltv_bps > 0,
          att.price_num > 0,
          list.has(att.holders, account),
          pool_out.address == pool_address,
          assets.lovelace_of(pool_out.value) >= assets.lovelace_of(
            pool_in.output.value,
          ),
          loan_out.address.stake_credential == Some(Inline(account)),
          assets.quantity_of(loan_out.value, own, name) == 1,
        }
      }
    }
  }

  mint(_r: Data, policy: PolicyId, self: Transaction) {
    pairs.has_key(self.withdrawals, Script(policy))
  }

  spend(_d: Option<Data>, _r: Data, own_ref: OutputReference, self: Transaction) {
    expect Some(own_in) =
      list.find(self.inputs, fn(i) { i.output_reference == own_ref })
    pairs.has_key(self.withdrawals, own_in.output.address.payment_credential)
  }

  publish(_r: Data, c: Certificate, _tx: Transaction) {
    accept_registration(c)
  }

  else(_) {
    fail
  }
}
