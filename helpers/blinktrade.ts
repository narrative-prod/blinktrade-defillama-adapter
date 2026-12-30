import { FetchOptions } from "../adapters/types";
import ADDRESSES from "./coreAssets.json";
import { CHAIN } from "./chains";
import { SOLANA_FLAT_TRANSFER_LAMPORTS } from "./solana";

// Blink (https://blinktrade.ai), formerly Interstate (interstate.trade): multichain trading app, 1% fee per trade.

/** Wallets that collect Blink's platform fee on Solana, in SOL and (since 2026-12-22) in USDC. */
export const SOLANA_FEE_WALLETS = [
  "Ax4iUgPm98B9wj3seGKaoGuTcuUmUDvJCK3YPkhrFuMz", // until 2026-10-22
  "9dMfijQFseqoz1K2mtkjNSc8GqVAKa7orQ5SeojYya3X", // since 2026-10-22; also pays gas and reward claims
  "6k8f1RUjaAWMYaA33sQCkpyA96jP1Za6337zd2qRoddD", // since 2026-12-13
];

// Blink's own FeeRouter contract. Every trade through it takes 1% of the native side and emits Trade.
// The current router has the same address on every chain; the previous ones were replaced on 2026-12-13
// and are kept so that earlier days can be refilled.
const FEE_ROUTER = "0x09a4CD3ff48d262Dd37CeFBC4FCb2F0c03555ecc";
const PREVIOUS_ROUTER_BSC_BASE = "0x40e49836068C12370738c7cdd941b4233dc251a5";
const PREVIOUS_ROUTER_ETHEREUM_ROBINHOOD = "0xc3173B695Fa0BF5aE29bD07CFdDecA78a03D7a47";

// The same router is also deployed on Arbitrum, Arc, Avalanche, Elysium, HyperEVM, Ink, MegaETH, Monad, Plasma,
// Unichain and X Layer. Those are left out until they have real activity.
export const chainConfig: Record<string, { start: string; routers?: string[] }> = {
  [CHAIN.SOLANA]: { start: "2026-09-09" },
  [CHAIN.BSC]: { start: "2026-10-28", routers: [PREVIOUS_ROUTER_BSC_BASE, FEE_ROUTER] },
  [CHAIN.BASE]: { start: "2026-10-30", routers: [PREVIOUS_ROUTER_BSC_BASE, FEE_ROUTER] },
  [CHAIN.ETHEREUM]: { start: "2026-11-03", routers: [PREVIOUS_ROUTER_ETHEREUM_ROBINHOOD, FEE_ROUTER] },
  [CHAIN.ROBINHOOD]: { start: "2026-11-07", routers: [PREVIOUS_ROUTER_ETHEREUM_ROBINHOOD, FEE_ROUTER] },
};

// buy:  amountIn = native spent, fee included. sell: amountOut = native received, after the fee.
const TRADE_EVENT =
  "event Trade(address indexed user, address indexed token, address indexed adapter, bool isBuy, uint256 amountIn, uint256 amountOut, uint256 fee, uint256 orderId)";

/** Native-token volume and fees of the window's FeeRouter trades, in wei. */
export async function getRouterTotals(options: FetchOptions) {
  const logs = await options.getLogs({ targets: chainConfig[options.chain].routers!, eventAbi: TRADE_EVENT });
  let volume = 0n;
  let fees = 0n;
  for (const log of logs) {
    volume += log.isBuy ? BigInt(log.amountIn) : BigInt(log.amountOut) + BigInt(log.fee);
    fees += BigInt(log.fee);
  }
  return { volume, fees };
}

export const quoted = (addresses: string[]) => addresses.map((a) => `'${a}'`).join(", ");

/**
 * Dune CTEs. `fee_payments`: what each transaction paid the fee wallets, one row per tx and asset.
 * `swaps`: the DEX trades of those transactions, one row per tx. The fee wallets also receive gas refunds and
 * internal transfers, so a payment is a trading fee only when its transaction is in `swaps`.
 */
export const solanaTradeCtes = `
    fee_payments AS (
      SELECT tx_id, '${ADDRESSES.solana.SOL}' AS mint, SUM(balance_change) AS amount
      FROM solana.account_activity
      WHERE TIME_RANGE
        AND tx_success
        AND address IN (${quoted(SOLANA_FEE_WALLETS)})
        AND balance_change > 0
        AND balance_change NOT IN (${SOLANA_FLAT_TRANSFER_LAMPORTS})
      GROUP BY tx_id
      UNION ALL
      SELECT tx_id, token_mint_address AS mint, SUM(amount) AS amount
      FROM tokens_solana.transfers
      WHERE TIME_RANGE
        AND action = 'transfer'
        AND token_mint_address = '${ADDRESSES.solana.USDC}'
        AND to_owner IN (${quoted(SOLANA_FEE_WALLETS)})
        AND from_owner NOT IN (${quoted(SOLANA_FEE_WALLETS)})
      GROUP BY tx_id, token_mint_address
    ),
    swaps AS (
      -- dex_solana.trades has a row per pool hop: keep the largest one, so a routed swap counts once
      SELECT tx_id, MAX(amount_usd) AS amount_usd
      FROM dex_solana.trades
      WHERE TIME_RANGE
        AND tx_id IN (SELECT tx_id FROM fee_payments)
        AND trader_id NOT IN (${quoted(SOLANA_FEE_WALLETS)})
      GROUP BY tx_id
    )`;
