// Copies the compiled engine into src/engine-code.js. Run after `forge build`.
import { readFileSync, writeFileSync } from 'node:fs';
const j = JSON.parse(readFileSync('out/Zenyx.sol/Zenyx.json')); if (Object.keys(j.deployedBytecode.immutableReferences || {}).length) throw new Error('the engine must not have immutables');
writeFileSync('src/engine-code.js', `// Generated from contracts/Zenyx.sol by tools/artifact.mjs.\nexport const CREATION = '${j.bytecode.object}';\nexport const RUNTIME = '${j.deployedBytecode.object}';\n`);
console.log('runtime bytes', (j.deployedBytecode.object.length - 2) / 2);
