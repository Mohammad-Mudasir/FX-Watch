# FX Watch

I built FX Watch because I kept switching between charts and the economic calendar while studying and working on other projects. I still use it to keep an eye on gold and forex. When something changes, I get a Telegram message explaining what happened and which chart to check.

FX Watch runs on Cloudflare Workers, so my computer can stay off. It uses predefined rules and never places trades.

## What it watches

- **Market structure.** The bot checks daily, 4-hour, 1-hour and 15-minute candles. It flags changes in direction, breaks of structure, liquidity sweeps, equal highs and lows, order blocks and fair value gaps.
- **Price reactions.** When price returns to a zone, the bot checks whether the candle confirms the reaction or breaks through the zone.
- **Economic news.** It warns about scheduled releases such as inflation and employment reports up to an hour in advance. For releases with a confirmed time, it pauses new setups on affected symbols from 30 minutes before to 15 minutes after the event.

## How to read an alert

A **Watch only** message means something worth reviewing happened. For example, gold might return to a 4-hour order block and close above it on the 15-minute chart. You can get this notice even when the entry rules haven't been met.

A **Paper setup** includes a reference price, stop, target, explanation and TradingView link. The bot looks for two kinds of setups during the London and New York sessions.

| Entry chart | Trend check |
| --- | --- |
| 15 minutes (M15) | Follows the hourly trend and shows whether the higher timeframes agree. |
| 1 hour (H1) | Requires the daily (D1) and 4-hour (H4) trends to agree. |

Both check for a liquidity sweep, a break in market structure and a confirmed return to a price gap. The bot also checks the spread and news calendar before sending a setup.

## Telegram commands

| Command | What it does |
| --- | --- |
| `/status` | Check the feeds, session and alert settings. |
| `/context` | See the latest trends and price zones across all four timeframes. |
| `/news` | View upcoming releases and pause times in Kabul time. |
| `/stats` | Review simulated results for M15 and H1 separately. |
| `/alerts all` | Enable all qualifying market notices. |
| `/alerts higher` | Limit market notices to D1 and H4. |
| `/alerts off` | Mute market notices while keeping paper setups and news alerts. |
| `/help` | Show the command list. |

The bot checks Telegram every five minutes. Send one command at a time and wait for the reply.

## How it runs

A scheduled JavaScript Worker uses REST APIs to get prices from [Biquote](https://biquote.io/docs/) and economic events from [ShowMyTrades](https://showmytrades.com/docs/api/economic-calendar). It scans charts every 15 minutes, saves settings and paper results in Cloudflare KV, and sends alerts through the [Telegram Bot API](https://core.telegram.org/bots/api).

## Run your own copy

1. Create a dedicated Telegram bot with [BotFather](https://t.me/BotFather).
2. Create a Cloudflare Worker and deploy the contents of `FX-Watch-5.js`.
3. Create a KV namespace and bind it to the Worker as `STATE`.
4. Add two Worker secrets. Set `BOT_TOKEN` to the token from BotFather and `PAIR_CODE` to a random 24-character string of letters and numbers. Keep both out of GitHub.
5. Add this Cron Trigger exactly as shown. The scan schedule depends on the minute values.

   ```text
   1,6,11,16,21,26,31,36,41,46,51,56 * * * *
   ```

6. In a private chat with your bot, send `/pair YOUR_CODE`, replacing `YOUR_CODE` with your pairing code. After confirmation, remove the `PAIR_CODE` secret and send `/status`.

Gold (`XAUUSD`) is the default. To monitor up to two additional forex pairs, set the optional `SYMBOLS` variable to a list such as `XAUUSD,EURUSD,GBPUSD`.

## Limitations

I use FX Watch for monitoring and paper trading. Prices can differ from broker quotes, and alerts can arrive late or be missed. The paper journal estimates outcomes using the initial spread and excludes fees and slippage. Its results don't establish live profitability.
