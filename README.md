<p align="center">
  <img src="https://raw.githubusercontent.com/zenyx-sbs/zenyx-sbs/main/media/start.gif" width="800" alt="The Zenyx start screen: a chrome letter Z spins together out of fragments, then the menu opens and a turning globe of dots flows into a knot, a sheet and a spiral">
</p>

<h1 align="center">Zenyx</h1>

<p align="center"><b>A flash arbitrage hunter for Robinhood Chain that starts like a game.</b></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@zenyx/cli"><img src="https://img.shields.io/npm/v/%40zenyx%2Fcli?style=flat-square&color=8c4450&labelColor=0a0708" alt="npm version"></a>
  <img src="https://img.shields.io/badge/node-22%2B-8c4450?style=flat-square&labelColor=0a0708" alt="Node 22 or newer">
  <img src="https://img.shields.io/badge/license-MIT-8c4450?style=flat-square&labelColor=0a0708" alt="MIT license">
  <a href="https://github.com/zenyx-sbs/zenyx-sbs/blob/main/CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributors-welcome-8c4450?style=flat-square&labelColor=0a0708" alt="Contributors welcome"></a>
  <a href="https://x.com/zenyx_sbs"><img src="https://img.shields.io/badge/follow-%40zenyx__sbs-8c4450?style=flat-square&labelColor=0a0708" alt="Zenyx on X"></a>
</p>

```sh
npx @zenyx/cli
```

<p align="center"><b>Zenyx is open to contributors everywhere.</b><br>It is young, it needs to grow, and we would be glad to build it with you. <a href="#build-it-with-us">Here is how to join.</a></p>

The same token often has two prices. Zenyx finds the gap between Uniswap v2, v3 and v4 pools, borrows the money, trades around the loop and pays it back, all in one transaction. If the loop does not pay, the transaction reverts and only gas is lost.

**It watches before it spends.** The chain is real from the first second, nothing is sent until you go live yourself, and looking around needs no key and no money.

> **Read this first.**
> Profit is not promised, and the contract has not been audited. In 246,000 recorded blocks, other hunters closed 7,087 loops worth about $4,758 before gas, and 84% of that value was gone within the same block. From a home connection you will nearly always be late.

## Start

You need Node 22 or newer and a terminal of at least 60 by 20 characters.

| | |
|---|---|
| Try it once | `npx @zenyx/cli` |
| Keep it | `npm install -g @zenyx/cli`, then just `zenyx` |
| Without motion | `zenyx --still` |
| Older console without fine dots | `zenyx --ascii` |

It has no dependencies, so it installs in seconds.

> **Windows:** if PowerShell says that running scripts is disabled, use Command Prompt, or add `.cmd`: `npx.cmd @zenyx/cli`, `npm.cmd install -g @zenyx/cli` and `zenyx.cmd`. There is no need to change your security settings.

The first start asks three things: which node to listen to, how bold to be, and whether you want a hunting key. Arrow keys and Enter do the rest.

| Menu | What it does |
|---|---|
| **Paper hunt** | Follows the real chain and tells you what it would have done |
| **Live hunt** | Strikes with your own key. Locked until you have a node, a key and the contract |
| **Look back** | Shows what was there in the last hours, and who took it |
| **How it hunts** | The four parts of a hunt, each with its own turning shape |
| **Limits** | Least profit, bid, loss per strike, gas per day, loan size |
| **Dashboard** | The live chain in your browser, and the way to go live with your wallet |

## Dashboard

```sh
zenyx dashboard
```

<img src="https://raw.githubusercontent.com/zenyx-sbs/zenyx-sbs/main/media/dashboard.webp" width="800" alt="The Zenyx dashboard on the real chain: a turning globe of tokens and pools, the gaps other hunters closed, a live feed, and the four steps to go live">

The page opens on the real chain. Every swap runs along its pool on the globe, a closed gap lights up as the loop it was, and the last ten minutes are filled in right away.

**Going live takes four steps on the same page:**

1. **Connect your wallet.** It owns the contract, pays the gas and receives the profit.
2. **Make a hunting key.** Blocks take about a tenth of a second, too fast to confirm each strike in a wallet, so a small encrypted key on your computer signs them. It holds gas only.
3. **Deploy your contract** from your wallet.
4. **Send a little gas** to the key, then go live with your password.

Stop whenever you like, and send the remaining gas back to your wallet. The page listens on `127.0.0.1` only and opens with a secret link that changes every time.

## Commands

| Command | |
|---|---|
| `zenyx` | The start screen |
| `zenyx dashboard` | The dashboard in your browser |
| `zenyx hunt` | A paper hunt, one line per event |
| `zenyx hunt --live` | A real hunt |
| `zenyx study` | Looks back over the last hour |
| `zenyx doctor` | Checks your node, latency, contract and key |
| `zenyx key` | Makes an encrypted hunting key |
| `zenyx deploy` | Puts the contract on chain, owned by your key |
| `zenyx withdraw <to>` | Sends the ETH of the hunting key somewhere else |

Add `--json` to `hunt` or `study` for output that programs can read. `zenyx help` lists every option.

## Hunting for real from the terminal

1. Rent a server in AWS us-east-2, close to the sequencer, and get your own node.
2. Run `zenyx key`. The key is encrypted with your password and stays in `~/.zenyx`. Send it a little ETH on Robinhood Chain for gas, and nothing you would miss.
3. Run `zenyx deploy --rpc <url>`. It shows the cost and asks before it sends anything. The fee starts at 5% of a profit, goes to whoever deployed the contract, and can never exceed 10%.
4. Run `zenyx hunt --live`.

| Limit | Option | Default |
|---|---|---|
| Least profit after costs | `--min` | $0.02 |
| Share of the profit to bid | `--tip` | 50% |
| Most a failed strike may cost | `--max-loss` | $0.05 |
| Gas for one day | `--daily-gas` | $2 |
| Largest loan | `--max-trade` | $5,000 |

The daily limit survives a restart.

## How it hunts

1. **Listen.** Pool prices are kept in memory and updated from swap events.
2. **Find.** Every swap is checked for loops of two to four trades, and a formula works out the best size.
3. **Rehearse.** The loop is tried on the real state before anything is sent. Most fail here, and that costs nothing.
4. **Bid.** Blocks are sorted by priority fee, so part of the profit is offered to be first.
5. **Strike.** The contract checks the price once more. A race lost at that point stops after about 34,000 gas.

Some pools are bait: they pay well in a simulation and keep the money in a real transaction. Rehearsals therefore look like real transactions, and a pool with a hook that fails three strikes in a row is skipped for a day. A cleverer trap can still fool a rehearsal. The strike then reverts and costs its gas.

**Known limits.** Zenyx assumes that liquidity is constant around the current price and that v2 pairs charge 0.3%, so first estimates can be too high. Each one is rehearsed before a strike, unless you pass `--instinct`.

## Build it with us

**This project is for everyone, wherever you live.** Zenyx has just started and it has to keep growing. We want to do that together with people from all over the world: developers, traders, designers, writers, testers, and anyone who is curious. You do not need permission, a title or years of experience. A first pull request is as welcome as a hundredth.

**We truly appreciate every person who gives their time to this project.** A fixed typo, a clear bug report, a sharp question or a whole new feature: each one makes Zenyx better, and we are grateful for it.

Good places to begin:

| If you like | You could work on |
|---|---|
| **Math** | Liquidity that changes with the price, so first estimates get closer to the truth |
| **Speed** | A faster path from a swap to a strike |
| **Solidity** | Reviewing the contract, more tests, less gas |
| **Security** | New kinds of bait pools, and rehearsals that see through them |
| **Design** | The dashboard, the terminal screens, accessibility |
| **Words** | Guides, examples, and explanations a newcomer can follow |
| **Testing** | Running it on Linux, macOS and unusual terminals, and telling us what breaks |

1. Read [CONTRIBUTING](https://github.com/zenyx-sbs/zenyx-sbs/blob/main/CONTRIBUTING.md). It takes you from a clone to a passing test run.
2. Pick something above, or [open an issue](https://github.com/zenyx-sbs/zenyx-sbs/issues) with your own idea.
3. Send a pull request. Small ones are perfect.

Thank you for being here. Let's build it together.

## License

MIT. The full contract source is in the package at `contracts/Zenyx.sol`. The parts of [viem](https://viem.sh) that Zenyx uses are included in `src/vendor`, with their licenses. This is software, not investment advice.
