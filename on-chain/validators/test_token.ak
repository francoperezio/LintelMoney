//// The preprod and devnet stand-in for USDrf. For testnets only: anyone can
//// mint and burn. `tag` only gives each test token its own policy id.

use cardano/assets.{PolicyId}
use cardano/transaction.{Transaction}

validator test_token(_tag: ByteArray) {
  mint(_redeemer: Data, _policy: PolicyId, _self: Transaction) {
    True
  }

  else(_) {
    fail
  }
}
