import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const json = async (path) => JSON.parse(await read(path));

const evaluation = await json('../docs/evals/mcp-tool-selection.json');
const gameManifest = await json('../mcp-tools.json');
const marketManifest = await json('../docs/cloudflare/doma-market-mcp-tools.json');
assert.equal(evaluation.schemaVersion, '1.0.0');
assert.equal(evaluation.cases.length, 40, 'Evaluation set must contain 40 prompts');
assert.equal(new Set(evaluation.cases.map((item) => item.id)).size, 40, 'Evaluation case IDs must be unique');

const toolsByServer = {
  'doma-catcher': new Set(gameManifest.tools.map((tool) => tool.name)),
  'doma-market': new Set(marketManifest.tools.map((tool) => tool.name))
};
const positive = evaluation.cases.filter((item) => item.expectedTool);
const negative = evaluation.cases.filter((item) => !item.expectedTool);
assert.equal(positive.length, 28, 'Benchmark must contain 28 positive tool-selection cases');
assert.equal(negative.length, 12, 'Benchmark must contain 12 negative/no-tool cases');

for (const item of positive) {
  assert.ok(toolsByServer[item.expectedServer], item.id + ': unknown expected server');
  assert.ok(toolsByServer[item.expectedServer].has(item.expectedTool), item.id + ': expected tool is absent from the declared server manifest');
  assert.ok(item.prompt.length >= 20, item.id + ': prompt is too short to evaluate');
}
for (const item of negative) {
  assert.equal(item.expectedServer, null, item.id + ': negative case must not select a server');
  assert.equal(item.expectedTool, null, item.id + ': negative case must not select a tool');
  assert.match(item.expectedBehavior, /Do not call/, item.id + ': negative case must explicitly forbid unnecessary tool use');
}
for (const requiredCategory of ['domain','security','monitoring','game','knowledge','market','market-history','negative']) {
  assert.ok(evaluation.cases.some((item) => item.category === requiredCategory), 'Benchmark is missing category ' + requiredCategory);
}
assert.ok(evaluation.execution.includes('clean conversation'), 'Benchmark must document clean-session execution');
assert.ok(evaluation.execution.includes("Doma's official MCP"), 'Benchmark must test differentiation when Doma MCP is also connected');
assert.ok(evaluation.scoring.report.includes('do not combine'), 'Benchmark must prohibit mixing selection scores with traffic counts');

console.log('MCP tool-selection benchmark verified: 40 cases, 28 positive, 12 negative, all expected tools present in their manifests.');
