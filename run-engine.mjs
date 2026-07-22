#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = { dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      out.dryRun = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const key = arg.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      out[key] = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

function fail(message) {
  console.error(`[director-engine] ${message}`);
  process.exit(1);
}

function validateSceneIR(scene) {
  if (!scene || typeof scene !== "object") fail("input must be a JSON object");
  if (!scene.sceneId || typeof scene.sceneId !== "string") fail("input.sceneId is required");
  if (!Array.isArray(scene.beats) || scene.beats.length === 0) fail("input.beats must be a non-empty array");

  for (const [index, beat] of scene.beats.entries()) {
    if (!beat || typeof beat !== "object") fail(`beats[${index}] must be an object`);
    if (!beat.shotId || typeof beat.shotId !== "string") fail(`beats[${index}].shotId is required`);
    if (beat.durationSec != null && Number(beat.durationSec) <= 0) fail(`beats[${index}].durationSec must be positive`);
  }
}

async function loadAdapter(engine) {
  const adapterPath = path.join(__dirname, engine, "adapter.mjs");
  try {
    return await import(pathToFileURL(adapterPath).href);
  } catch (err) {
    fail(`unsupported engine "${engine}" or adapter load failed: ${err.message}`);
  }
}

const args = parseArgs(process.argv.slice(2));
if (!args.engine) fail("--engine is required, e.g. --engine gmod");
if (!args.input) fail("--input is required, e.g. --input director-engines/examples/shot-ir.sample.json");

const inputPath = path.resolve(process.cwd(), args.input);
const raw = await fs.readFile(inputPath, "utf8");
const scene = JSON.parse(raw);
validateSceneIR(scene);

const adapter = await loadAdapter(args.engine);
if (typeof adapter.run !== "function") fail(`${args.engine}/adapter.mjs must export run(scene, options)`);

const result = await adapter.run(scene, {
  ...args,
  dryRun: args.dryRun,
  inputPath,
  cwd: process.cwd()
});

console.log(JSON.stringify({
  ok: true,
  engine: args.engine,
  dryRun: args.dryRun,
  result
}, null, 2));
