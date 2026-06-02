import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

function defaultQueuePath() {
  return path.join(os.homedir(), "qianwen-director", "gmod", "inbox.jsonl");
}

function actorAsset(scene, actorId) {
  return scene.assets?.actors?.[actorId] || {};
}

function propAsset(scene, propId) {
  return scene.assets?.props?.[propId] || {};
}

function compileBeat(scene, beat) {
  const commands = [
    {
      type: "shot_begin",
      sceneId: scene.sceneId,
      shotId: beat.shotId,
      title: scene.title || "",
      durationSec: Number(beat.durationSec || 5)
    }
  ];

  for (const actor of beat.actors || []) {
    const asset = actorAsset(scene, actor.id);
    commands.push({
      type: "spawn_actor",
      shotId: beat.shotId,
      actorId: actor.id,
      displayName: asset.displayName || actor.id,
      model: asset.model || "",
      position: actor.position || null,
      action: actor.action || "",
      emotion: actor.emotion || ""
    });
  }

  for (const prop of beat.props || []) {
    const asset = propAsset(scene, prop.id);
    commands.push({
      type: "set_prop_state",
      shotId: beat.shotId,
      propId: prop.id,
      model: asset.model || "",
      state: prop.state || "",
      position: prop.position || null
    });
  }

  if (beat.camera) {
    commands.push({
      type: "set_camera",
      shotId: beat.shotId,
      preset: beat.camera.preset || "",
      target: beat.camera.target || "",
      movement: beat.camera.movement || ""
    });
  }

  if (beat.dialogue) {
    commands.push({
      type: "play_dialogue",
      shotId: beat.shotId,
      text: String(beat.dialogue)
    });
  }

  commands.push({
    type: "shot_end",
    sceneId: scene.sceneId,
    shotId: beat.shotId
  });

  return commands;
}

function compileScene(scene) {
  return scene.beats.flatMap((beat) => compileBeat(scene, beat));
}

export async function run(scene, options = {}) {
  const commands = compileScene(scene);
  const queuePath = process.env.GMOD_DIRECTOR_QUEUE || defaultQueuePath();

  if (options.dryRun) {
    return {
      mode: "dry-run",
      queuePath,
      commandCount: commands.length,
      commands
    };
  }

  await fs.mkdir(path.dirname(queuePath), { recursive: true });
  const lines = commands.map((command) => JSON.stringify({
    ...command,
    queuedAt: new Date().toISOString()
  })).join("\n") + "\n";
  await fs.appendFile(queuePath, lines, "utf8");

  return {
    mode: "queued",
    queuePath,
    commandCount: commands.length,
    note: "Start the GMod qianwen_director addon and point it at this queue file."
  };
}

