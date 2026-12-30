import { Dependencies, FetchOptions, SimpleAdapter } from "../adapters/types";
import { chainConfig, getRouterTotals, solanaTradeCtes } from "../helpers/blinktrade";
import { CHAIN } from "../helpers/chains";
import { queryDuneSql } from "../helpers/dune";
import { assertDuneSolanaIndexed } from "../helpers/duneSolanaDex";

const fetchSolana = async (options: FetchOptions) => {
  assertDuneSolanaIndexed(options);
  const [row] = await queryDuneSql(options, `
    WITH ${solanaTradeCtes}
    SELECT COALESCE(SUM(amount_usd), 0) AS volume_usd FROM swaps
  `);
  if (!row) throw new Error("blinktrade: Dune returned no volume row");
  return { dailyVolume: row.volume_usd };
};

const fetch = async (options: FetchOptions) => {
  if (options.chain === CHAIN.SOLANA) return fetchSolana(options);
  const { volume } = await getRouterTotals(options);
  const dailyVolume = options.createBalances();
  dailyVolume.addGasToken(volume);
  return { dailyVolume };
};

const adapter: SimpleAdapter = {
  version: 1, // the Solana leg runs on Dune
  fetch,
  adapter: chainConfig,
  dependencies: [Dependencies.DUNE],
  isExpensiveAdapter: true,
  doublecounted: true, // the swaps execute on DEXs that are listed on their own
  methodology: {
    Volume:
      "Value of the swaps made through Blink, each counted once even when routed through several pools. On Solana a swap counts when its transaction pays Blink's fee wallets, so swaps that paid no fee are not included. On EVM chains it is the native-token side of every trade executed by Blink's FeeRouter contract.",
  },
};

export default adapter;
