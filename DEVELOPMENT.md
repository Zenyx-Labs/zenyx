# Working on Zenyx

This file is not part of the npm package.

## Build and test

```sh
npm install --ignore-scripts
npm run build:engine
npm test
```

`npm run dashboard:build` builds the dashboard from `web/dashboard` into `dashboard/`, which the package carries.

The tests run on a private chain with the Uniswap v3 and v4 bytecode of Robinhood Chain, downloaded once.

## Shipping viem

`npm run vendor` collects the used parts of viem in `src/vendor`. Run it after changing the version of viem, then run the tests.
