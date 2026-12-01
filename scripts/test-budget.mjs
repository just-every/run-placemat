import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import ts from 'typescript';
import {verificationPlan} from './verify-app.mjs';

const testDirectory = resolve('tests');

function apiCases(path, seen) {
 if (seen.has(path)) return 0;
 seen.add(path);

 const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
 const testNames = new Set();
 let count = 0;
 for (const statement of file.statements.filter(ts.isImportDeclaration)) {
  const specifier = statement.moduleSpecifier.text;
  if (specifier === 'node:test') {
   const binding = statement.importClause;
   if (binding?.name) testNames.add(binding.name.text);
   if (binding?.namedBindings && ts.isNamedImports(binding.namedBindings)) {
    for (const {name, propertyName} of binding.namedBindings.elements) {
     if (['test', 'it'].includes((propertyName ?? name).text)) testNames.add(name.text);
    }
   }
  } else if (specifier.startsWith('.') && specifier.endsWith('.mjs')) {
   const imported = resolve(dirname(path), specifier);
   if (imported.startsWith(`${testDirectory}/`)) count += apiCases(imported, seen);
  }
 }

 function visit(node) {
  if (ts.isCallExpression(node)) {
   const callee = node.expression;
   const name = ts.isPropertyAccessExpression(callee) && ['only', 'skip', 'todo'].includes(callee.name.text)
    ? callee.expression : callee;
   if (ts.isIdentifier(name) && testNames.has(name.text)) count++;
  }
  ts.forEachChild(node, visit);
 }
 if (testNames.size) visit(file);
 return count;
}

const plan = await verificationPlan();
const commands = [...plan.push, ...plan.nightly].flatMap(shard => shard.commands);
let api = 0;
let journeys = 0;
for (const command of commands) {
 const shard = /^node scripts\/test-api-shard\.mjs (\d+)$/.exec(command);
 if (shard) {
  const files = JSON.parse(execFileSync(process.execPath, ['scripts/test-api-shard.mjs', shard[1], '--list'], {encoding: 'utf8'}));
  for (const file of files) api += apiCases(resolve(file), new Set());
 } else if (/^(?:\S+=\S+ )*node tests\/|^pnpm run test:/.test(command)) {
  journeys++;
 }
}

const count = api + journeys;
const budget = JSON.parse(readFileSync('test-budget.json', 'utf8'));
console.log(`Test budget: ${count}/${budget.cap} (${api} API cases, ${journeys} journey commands)`);
if (!Number.isSafeInteger(budget.cap) || count > budget.cap || count !== budget.count) {
 console.error(`Expected an accurate test-budget.json within its cap. Recorded count: ${budget.count}.`);
 process.exitCode = 1;
}
