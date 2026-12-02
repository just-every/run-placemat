import {readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';

const [shard, mode] = process.argv.slice(2);
if (!['1', '2', '3', '4'].includes(shard) || (mode && mode !== '--list') || process.argv.length > 4) {
 throw Error('Usage: test-api-shard.mjs 1|2|3|4 [--list]');
}
const files = (await readdir('./tests/api')).filter(name => name.endsWith('.test.mjs')).sort();
// Each file is one product area; spread them across the four jobs, keeping
// each file's cases serial.
const partition = files.filter((_, index) => index % 4 === Number(shard) - 1);
const selected = partition.map(name => `./tests/api/${name}`);
if (!selected.length) throw Error('Empty API shard');
if (mode === '--list') console.log(JSON.stringify(selected));
else {
 const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...selected], {stdio: 'inherit'});
 if (result.error) throw result.error;
 process.exit(result.status ?? 1);
}
