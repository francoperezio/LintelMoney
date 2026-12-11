//// `mock_oracle`: our stand-in price feed, in Charli3's push-oracle datum
//// format (`stocky/types.OracleDatum`). One UTxO holds the `OracleFeed` NFT;
//// the owner rewrites its datum from a public price API. The market reads the
//// feed by its NFT, named in the market settings, so a real feed in the same
//// format replaces it with a settings change. Spec: `spec/lending.md`, "Price".

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Input, NoDatum, Output, OutputReference, Transaction}

pub const feed_name: AssetName = "OracleFeed"

validator mock_oracle(owner: VerificationKeyHash, seed: OutputReference) {
  /// One feed NFT, once: the seed is spent. The owner may burn it.
  mint(_redeemer: Data, policy: PolicyId, self: Transaction) {
    when self.mint |> assets.tokens(policy) |> dict.to_pairs is {
      [Pair(name, 1)] ->
        name == feed_name && list.any(
          self.inputs,
          fn(i) { i.output_reference == seed },
        )
      [Pair(name, -1)] ->
        name == feed_name && list.has(self.extra_signatories, owner)
      _ -> False
    }
  }

  /// Publishing a price: the owner signed.
  spend(
    _datum: Option<Data>,
    _redeemer: Data,
    _own: OutputReference,
    self: Transaction,
  ) {
    list.has(self.extra_signatories, owner)
  }

  else(_) {
    fail
  }
}

// ------------------------------------------------------------------ tests

const owner_key = #"01010101010101010101010101010101010101010101010101010101"

const policy = #"02020202020202020202020202020202020202020202020202020202"

fn seed_ref() -> OutputReference {
  OutputReference { transaction_id: #"aa", output_index: 0 }
}

fn minting(
  qty: Int,
  name: AssetName,
  spent: List<OutputReference>,
) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: list.map(
      spent,
      fn(r) {
        Input {
          output_reference: r,
          output: Output {
            address: address.from_verification_key(owner_key),
            value: assets.from_lovelace(5_000_000),
            datum: NoDatum,
            reference_script: None,
          },
        }
      },
    ),
    mint: assets.from_asset(policy, name, qty),
  }
}

test mint_the_feed_with_the_seed() {
  mock_oracle.mint(
    owner_key,
    seed_ref(),
    Void,
    policy,
    minting(1, feed_name, [seed_ref()]),
  )
}

test mint_without_the_seed() fail {
  mock_oracle.mint(
    owner_key,
    seed_ref(),
    Void,
    policy,
    minting(
      1,
      feed_name,
      [OutputReference { transaction_id: #"bb", output_index: 0 }],
    ),
  )
}

test mint_two_feeds() fail {
  mock_oracle.mint(
    owner_key,
    seed_ref(),
    Void,
    policy,
    minting(2, feed_name, [seed_ref()]),
  )
}

test mint_another_name() fail {
  mock_oracle.mint(
    owner_key,
    seed_ref(),
    Void,
    policy,
    minting(1, "Other", [seed_ref()]),
  )
}

test burn_by_the_owner() {
  mock_oracle.mint(
    owner_key,
    seed_ref(),
    Void,
    policy,
    Transaction { ..minting(-1, feed_name, []), extra_signatories: [owner_key] },
  )
}

test burn_by_someone_else() fail {
  mock_oracle.mint(
    owner_key,
    seed_ref(),
    Void,
    policy,
    minting(-1, feed_name, []),
  )
}

test publish_by_the_owner() {
  mock_oracle.spend(
    owner_key,
    seed_ref(),
    None,
    Void,
    seed_ref(),
    Transaction { ..transaction.placeholder, extra_signatories: [owner_key] },
  )
}

test publish_by_someone_else() fail {
  mock_oracle.spend(
    owner_key,
    seed_ref(),
    None,
    Void,
    seed_ref(),
    transaction.placeholder,
  )
}
