import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import ts from 'typescript';
import {verificationPlan} from './verify-app.mjs';

const testDirectory = resolve('tests');
const cap = 200;
const caseMethods = new Set(['test', 'it']);
const caseModifiers = new Set(['only', 'skip', 'todo']);
const preparationCommands = new Set([
 'node scripts/test-budget.mjs',
 'pnpm run check --profile first-party',
 'pnpm run build',
 'pnpm run build --site --no-queue',
 'pnpm run typecheck',
]);

function apiCases(path, seen) {
 if (seen.has(path)) return 0;
 seen.add(path);

 const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
 const testNames = new Set();
 const namespaces = new Set();
 let count = 0;

 function countImport(specifier) {
  if (!specifier.startsWith('.') || !specifier.endsWith('.mjs')) return;
  const imported = resolve(dirname(path), specifier);
  const location = relative(testDirectory, imported);
  if (!isAbsolute(location) && !location.startsWith(`..${sep}`)) count += apiCases(imported, seen);
 }

 for (const statement of file.statements) {
  if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
   countImport(statement.moduleSpecifier.text);
  }
  if (!ts.isImportDeclaration(statement)) continue;
  if (statement.moduleSpecifier.text !== 'node:test') {
   countImport(statement.moduleSpecifier.text);
   continue;
  }
  const binding = statement.importClause;
  if (binding?.name) testNames.add(binding.name.text);
  const named = binding?.namedBindings;
  if (named && ts.isNamespaceImport(named)) namespaces.add(named.name.text);
  if (named && ts.isNamedImports(named)) {
   for (const {name, propertyName} of named.elements) {
    if (caseMethods.has((propertyName ?? name).text)) testNames.add(name.text);
   }
  }
 }

 function isCase(callee) {
  if (ts.isIdentifier(callee)) return testNames.has(callee.text);
  if (!ts.isPropertyAccessExpression(callee)) return false;
  if (caseModifiers.has(callee.name.text)) return isCase(callee.expression);
  const receiver = callee.expression;
  return caseMethods.has(callee.name.text) && ts.isIdentifier(receiver) &&
   (namespaces.has(receiver.text) || testNames.has(receiver.text));
 }

 function visit(node) {
  if (ts.isCallExpression(node)) {
   if (isCase(node.expression)) count++;
   const [specifier] = node.arguments;
   if (node.expression.kind === ts.SyntaxKind.ImportKeyword && specifier && ts.isStringLiteralLike(specifier)) countImport(specifier.text);
  }
  ts.forEachChild(node, visit);
 }
 visit(file);
 return count;
}

const plan = await verificationPlan();
const commands = [...plan.push, ...plan.nightly].flatMap(shard => shard.commands);
let api = 0;
let journeys = 0;
for (const command of commands) {
 if (preparationCommands.has(command) || /^node scripts\/contract-docs\.mjs check(?: [A-Z]+(?:-[A-Z]+)*-\d+)+$/.test(command)) continue;
 const shard = /^node scripts\/test-api-shard\.mjs ([1-4])$/.exec(command);
 if (shard) {
  const files = JSON.parse(execFileSync(process.execPath, ['scripts/test-api-shard.mjs', shard[1], '--list'], {encoding: 'utf8'}));
  for (const file of files) api += apiCases(resolve(file), new Set());
 } else if (/^(?:\w+=\S+ )*node tests\/[\w/-]+\.mjs$|^pnpm run test:(?:site|runtime|install)$/.test(command)) {
  journeys++;
 } else {
  throw Error(`Unclassified Verify command: ${command}`);
 }
}

const count = api + journeys;
console.log(`Test budget: ${count}/${cap} (${api} API cases, ${journeys} journey commands)`);
if (count > cap) {
 console.error(`Verify exceeds the ${cap}-test cap by ${count - cap}.`);
 process.exitCode = 1;
}
