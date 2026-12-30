# Blink (blinktrade.ai) DefiLlama adapter

Volume and fees adapters for Blink, formerly Interstate, written for [DefiLlama/dimension-adapters](https://github.com/DefiLlama/dimension-adapters).

- `dexs/blinktrade.ts`: daily volume
- `fees/blinktrade.ts`: daily fees and revenue
- `helpers/blinktrade.ts`: fee wallets, FeeRouter addresses and shared queries

These files do not run on their own. Copy them into the same folders of a dimension-adapters checkout, then run:

    npm test dexs blinktrade 2026-12-23
    npm test fees blinktrade 2026-12-23

The Solana part needs a Dune API key and has not been run on Dune yet.

Written against dimension-adapters commit 2988261f.
