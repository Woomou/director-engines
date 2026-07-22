#!/usr/bin/env node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const dataPath = process.env.GMOD_DIRECTOR_DATA || path.join(os.homedir(), "qianwen-director", "gmod-data");
const command = process.argv[2] || "status";

if (command === "status") {
  try {
    console.log(await fs.readFile(path.join(dataPath, "status.json"), "utf8"));
  } catch (error) {
    console.error(JSON.stringify({state: "offline", dataPath, error: error.message}, null, 2));
    process.exitCode = 1;
  }
} else if (command === "stop") {
  await fs.mkdir(dataPath, {recursive: true});
  const target = path.join(dataPath, "control.json");
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify({protocol: "qianwen-director/1", nonce: `${Date.now()}-${process.pid}`, action: "stop"}, null, 2));
  await fs.rename(temp, target);
  console.log(JSON.stringify({ok: true, action: "stop", dataPath}, null, 2));
} else {
  console.error("Usage: node director-engines/gmod/control.mjs [status|stop]");
  process.exitCode = 1;
}
