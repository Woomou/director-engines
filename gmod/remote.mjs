#!/usr/bin/env node
import {execFile} from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {compileScene} from "./adapter.mjs";

const exec = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const command = args.shift() || "status";
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  args.splice(index, 2);
  return value;
};
const host = option("--host", process.env.GMOD_DIRECTOR_HOST || "amdwsl-zt");
const gmodRoot = option("--gmod-root", process.env.GMOD_REMOTE_ROOT || "/mnt/d/SteamLibrary/steamapps/common/GarrysMod/garrysmod");
const dataDir = `${gmodRoot}/data/qianwen_director`;

async function ssh(...remoteArgs) {
  return exec("ssh", [host, ...remoteArgs], {maxBuffer: 4 * 1024 * 1024});
}

async function uploadAtomic(localFile, remoteFile) {
  const temp = `${remoteFile}.upload`;
  await exec("scp", [localFile, `${host}:${temp}`]);
  await ssh("mv", temp, remoteFile);
}

if (command === "install") {
  const addon = path.join(here, "addon", "qianwen_director");
  const target = `${gmodRoot}/addons/qianwen_director`;
  await ssh("mkdir", "-p", target);
  await exec("scp", ["-r", `${addon}/.`, `${host}:${target}/`]);
  console.log(JSON.stringify({ok: true, command, host, target, note: "Restart the current map or GMod to load autorun files."}, null, 2));
} else if (command === "submit") {
  const input = args[0];
  if (!input) throw new Error("submit requires a Scene IR JSON path");
  const record = option("--record", "none");
  const scene = JSON.parse(await fs.readFile(path.resolve(input), "utf8"));
  const job = compileScene(scene, {record});
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "qwd-"));
  try {
    const jobFile = path.join(tempDir, `${job.jobId}.json`);
    const controlFile = path.join(tempDir, "control.json");
    await fs.writeFile(jobFile, JSON.stringify(job, null, 2));
    await fs.writeFile(controlFile, JSON.stringify({
      protocol: "qianwen-director/1", nonce: `${Date.now()}-${process.pid}`,
      action: "play", jobFile: `jobs/${job.jobId}.json`
    }, null, 2));
    await ssh("mkdir", "-p", `${dataDir}/jobs`);
    await uploadAtomic(jobFile, `${dataDir}/jobs/${job.jobId}.json`);
    await uploadAtomic(controlFile, `${dataDir}/control.json`);
    console.log(JSON.stringify({ok: true, command, host, jobId: job.jobId, durationSec: job.durationSec, recording: job.recording}, null, 2));
  } finally {
    await fs.rm(tempDir, {recursive: true, force: true});
  }
} else if (command === "stop") {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "qwd-"));
  try {
    const controlFile = path.join(tempDir, "control.json");
    await fs.writeFile(controlFile, JSON.stringify({protocol: "qianwen-director/1", nonce: `${Date.now()}-${process.pid}`, action: "stop"}, null, 2));
    await ssh("mkdir", "-p", dataDir);
    await uploadAtomic(controlFile, `${dataDir}/control.json`);
    console.log(JSON.stringify({ok: true, command, host}, null, 2));
  } finally {
    await fs.rm(tempDir, {recursive: true, force: true});
  }
} else if (command === "status") {
  try {
    const result = await ssh("cat", `${dataDir}/status.json`);
    process.stdout.write(result.stdout);
  } catch {
    console.log(JSON.stringify({state: "offline", reason: "status file not found", host}, null, 2));
    process.exitCode = 1;
  }
} else {
  throw new Error("Usage: remote.mjs [install|submit <scene.json> [--record none|demo|video]|status|stop] [--host name]");
}
