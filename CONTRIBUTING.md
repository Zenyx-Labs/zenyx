# Contributing to Zenyx

Thank you for looking at this page. Zenyx is open to contributors all over the world, and every kind of help counts: code, tests, design, documentation, bug reports and good questions. We appreciate the time you give it.

Please write issues, pull requests and code comments in English, so that everyone can follow. It does not have to be perfect English.

## Set it up

You need Git and Node 22 or newer.

```sh
git clone https://github.com/zenyx-sbs/zenyx-sbs.git
cd zenyx-sbs
npm install --ignore-scripts
npm run build:engine
npm test
node bin/zenyx.js
```

`--ignore-scripts` is needed on Windows and fine everywhere. `build:engine` compiles the contract. The tests run on a private chain on your own computer with the real Uniswap bytecode, which is downloaded once. They never touch real money.

## Find your way

| Folder | What is in it |
|---|---|
| `contracts` | `Zenyx.sol`, the contract that borrows, trades and repays |
| `src` | The hunter: prices, loops, rehearsals, strikes, keys |
| `src/cli` | The terminal screens |
| `src/dash` | The local server behind the dashboard |
| `web/dashboard` | The dashboard itself, in React |
| `test` | Everything that must keep working |
| `research` | Scripts that measured the chain |

To change the dashboard, run `npm install --prefix web --ignore-scripts` once and `npm run dashboard:build` after each change. The built files in `dashboard` belong in your pull request.

## Send a change

1. Fork the repository and make a branch.
2. Keep one idea per pull request. For something large, open an issue first so that nobody works for nothing.
3. Add or update a test when behavior changes, and run `npm test`.
4. Describe what changed and why. A picture helps for anything visible.

## What we hold on to

- Nothing is sent to the chain unless the person has clearly chosen to go live.
- Keys and passwords never appear in logs, errors, events or the dashboard.
- The limits on gas and losses always apply.
- The published package has no dependencies.
- We make no promises about profit, and we do not invent numbers.

## Found a security problem?

Please do not open a public issue. Write to [@zenyx_sbs on X](https://x.com/zenyx_sbs) first and give us a chance to fix it.

## Be kind

People come here from many places and with different experience. Assume good intentions, explain patiently, and criticize the code and never the person.

By contributing you agree that your work is published under the MIT license of this project.
