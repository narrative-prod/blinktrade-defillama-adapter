import { Dependencies, FetchOptions, SimpleAdapter } from "../adapters/types";
import { chainConfig, getRouterTotals, quoted, solanaTradeCtes, SOLANA_FEE_WALLETS } from "../helpers/blinktrade";
import { CHAIN } from "../helpers/chains";
import ADDRESSES from "../helpers/coreAssets.json";
import { queryDuneSql } from "../helpers/dune";
import { assertDuneSolanaIndexed } from "../helpers/duneSolanaDex";

const LABELS = {
  FEES: "Trading Fees",
  TO_PROTOCOL: "Trading Fees To Protocol",
  PAYOUTS: "Cashback And Referral Payouts",
};

// Pays users' cashback and referral claims, e.g.
// 4qMFiuVD2x... on 2026-12-18 (0.227287865 SOL). It signs a claim alone. The gas top-ups it also sends are
// co-signed by the user, so transactions with a second signature are not payouts.
const SOLANA_PAYOUT_WALLET = "9dMfijQFseqoz1K2mtkjNSc8GqVAKa7orQ5SeojYya3X";

const fetchSolana = async (options: FetchOptions) => {
  assertDuneSolanaIndexed(options);
  const rows = await queryDuneSql(options, `
    WITH ${solanaTradeCtes},
    payout_txs AS (
      SELECT id
      FROM solana.transactions
      WHERE TIME_RANGE
        AND success
        AND signer = '${SOLANA_PAYOUT_WALLET}'
        AND CARDINALITY(signatures) = 1
    )
    SELECT 'fee' AS kind, p.mint, SUM(p.amount) AS amount
    FROM fee_payments p
    JOIN swaps s ON s.tx_id = p.tx_id
    GROUP BY p.mint
    UNION ALL
    SELECT 'payout' AS kind, '${ADDRESSES.solana.SOL}' AS mint, COALESCE(SUM(t.lamports), 0) AS amount
    FROM system_program_solana.system_program_call_Transfer t
    JOIN payout_txs x ON x.id = t.call_tx_id
    WHERE t.call_block_time >= from_unixtime(${options.startTimestamp})
      AND t.call_block_time < from_unixtime(${options.endTimestamp})
      AND t.account_from = '${SOLANA_PAYOUT_WALLET}'
      AND t.account_to NOT IN (${quoted(SOLANA_FEE_WALLETS)})
  `);
  // The payout row is always returned, so an empty answer is a failed query and not a quiet day.
  if (!rows.length) throw new Error("blinktrade: Dune returned no fee rows");

  const dailyFees = options.createBalances();
  const dailyRevenue = options.createBalances();
  const dailySupplySideRevenue = options.createBalances();
  for (const { kind, mint, amount } of rows) {
    if (kind === "fee") {
      dailyFees.add(mint, amount, LABELS.FEES);
      dailyRevenue.add(mint, amount, LABELS.TO_PROTOCOL);
    } else {
      dailySupplySideRevenue.add(mint, amount, LABELS.PAYOUTS);
      dailyRevenue.add(mint, -Number(amount), LABELS.TO_PROTOCOL);
    }
  }
  return { dailyFees, dailyRevenue, dailyProtocolRevenue: dailyRevenue.clone(), dailySupplySideRevenue };
};

const fetchEvm = async (options: FetchOptions) => {
  const { fees } = await getRouterTotals(options);
  const dailyFees = options.createBalances();
  const dailyRevenue = options.createBalances();
  dailyFees.addGasToken(fees, LABELS.FEES);
  dailyRevenue.addGasToken(fees, LABELS.TO_PROTOCOL);
  // Cashback earned on these chains is claimed separately and is not tracked here yet.
  return { dailyFees, dailyRevenue, dailyProtocolRevenue: dailyRevenue.clone(), dailySupplySideRevenue: 0 };
};

const fetch = async (options: FetchOptions) =>
  options.chain === CHAIN.SOLANA ? fetchSolana(options) : fetchEvm(options);

const toProtocol = {
  [LABELS.TO_PROTOCOL]: "Trading fees less the cashback and referral rewards that users claimed that day on Solana.",
};

const adapter: SimpleAdapter = {
  version: 1, // the Solana leg runs on Dune
  fetch,
  adapter: chainConfig,
  dependencies: [Dependencies.DUNE],
  isExpensiveAdapter: true,
  allowNegativeValue: true, // rewards build up over days and are claimed at once, so a day's claims can exceed its fees
  methodology: {
    Fees: "The 1% fee Blink charges on each trade. On Solana it is the SOL and USDC that swaps pay into Blink's fee wallets; on EVM chains it is the fee taken by Blink's FeeRouter contract.",
    Revenue: "Fees less the cashback and referral rewards claimed by users. Rewards count on the day they are claimed. Claims on EVM chains are not deducted yet.",
    ProtocolRevenue: "Same as Revenue: Blink keeps all fees that are not paid back to users.",
    SupplySideRevenue: "Cashback and referral rewards claimed by users on Solana.",
  },
  breakdownMethodology: {
    Fees: { [LABELS.FEES]: "1% fee paid by users on each trade." },
    Revenue: toProtocol,
    ProtocolRevenue: toProtocol,
    SupplySideRevenue: { [LABELS.PAYOUTS]: "SOL sent to users who claim their cashback and referral rewards." },
  },
};

export default adapter;
