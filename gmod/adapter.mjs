import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const safeId = (value) => String(value || "scene").replace(/[^a-zA-Z0-9_-]/g, "_");

function defaultDataPath() {
  return process.env.GMOD_DIRECTOR_DATA || path.join(os.homedir(), "qianwen-director", "gmod-data");
}

function actorAsset(scene, actorId) {
  return scene.assets?.actors?.[actorId] || {};
}

function propAsset(scene, propId) {
  return scene.assets?.props?.[propId] || {};
}

function normalizeTransform(value = {}) {
  return {
    x: Number(value.x || 0), y: Number(value.y || 0), z: Number(value.z || 0),
    pitch: Number(value.pitch || value.p || 0),
    yaw: Number(value.yaw || value.y || 0),
    roll: Number(value.roll || value.r || 0)
  };
}

export function compileScene(scene, options = {}) {
  let cursorSec = 0;
  const events = [];
  const push = (atSec, type, payload = {}) => events.push({atSec, type, ...payload});

  push(0, "scene_reset");
  for (const beat of scene.beats) {
    const durationSec = Number(beat.durationSec || 5);
    const startSec = beat.startSec == null ? cursorSec : Number(beat.startSec);
    const endSec = startSec + durationSec;
    push(startSec, "shot_begin", {shotId: beat.shotId, durationSec});

    for (const actor of beat.actors || []) {
      const asset = actorAsset(scene, actor.id);
      push(startSec + Number(actor.atSec || 0), "actor_set", {
        shotId: beat.shotId,
        actorId: actor.id,
        displayName: asset.displayName || actor.id,
        model: actor.model || asset.model || "",
        transform: normalizeTransform(actor.position || actor.transform),
        action: actor.action || "idle",
        sequence: actor.sequence || "",
        emotion: actor.emotion || "",
        lookAt: actor.lookAt || null
      });
    }

    for (const prop of beat.props || []) {
      const asset = propAsset(scene, prop.id);
      push(startSec + Number(prop.atSec || 0), "prop_set", {
        shotId: beat.shotId,
        propId: prop.id,
        model: prop.model || asset.model || "",
        transform: normalizeTransform(prop.position || prop.transform),
        state: prop.state || ""
      });
    }

    if (beat.camera) {
      const camera = beat.camera;
      push(startSec, "camera_set", {
        shotId: beat.shotId,
        preset: camera.preset || "medium",
        target: camera.target || "",
        movement: camera.movement || "static",
        from: camera.from ? normalizeTransform(camera.from) : null,
        to: camera.to ? normalizeTransform(camera.to) : null,
        fov: Number(camera.fov || 75),
        durationSec: Number(camera.durationSec || durationSec)
      });
    }

    const dialogues = Array.isArray(beat.dialogue) ? beat.dialogue :
      (beat.dialogue ? [{text: String(beat.dialogue)}] : []);
    for (const dialogue of dialogues) {
      const atSec = startSec + Number(dialogue.atSec || 0);
      push(atSec, "dialogue", {
        shotId: beat.shotId,
        actorId: dialogue.actorId || "",
        text: String(dialogue.text || ""),
        audio: dialogue.audio || "",
        durationSec: Number(dialogue.durationSec || Math.max(1.5, String(dialogue.text || "").length * 0.18))
      });
    }

    for (const event of beat.events || []) {
      push(startSec + Number(event.atSec || 0), String(event.type || "noop"), event.payload || {});
    }
    push(endSec, "shot_end", {shotId: beat.shotId});
    cursorSec = Math.max(cursorSec, endSec);
  }

  push(cursorSec, "scene_end");
  events.sort((a, b) => a.atSec - b.atSec);
  return {
    protocol: "qianwen-director/1",
    jobId: `${safeId(scene.sceneId)}-${Date.now()}`,
    sceneId: scene.sceneId,
    title: scene.title || "",
    map: scene.gmod?.map || "",
    durationSec: cursorSec,
    recording: {
      mode: options.record || scene.gmod?.recording?.mode || "none",
      name: safeId(scene.gmod?.recording?.name || scene.sceneId),
      codec: scene.gmod?.recording?.codec || "h264",
      fps: Number(scene.gmod?.recording?.fps || 30)
    },
    events
  };
}

async function writeAtomic(filePath, content) {
  const temp = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(temp, content, "utf8");
  await fs.rename(temp, filePath);
}

export async function run(scene, options = {}) {
  const job = compileScene(scene, options);
  const dataPath = defaultDataPath();
  const jobsPath = path.join(dataPath, "jobs");
  const jobPath = path.join(jobsPath, `${job.jobId}.json`);
  const controlPath = path.join(dataPath, "control.json");

  if (options.dryRun) return {mode: "dry-run", dataPath, job};

  await fs.mkdir(jobsPath, {recursive: true});
  await writeAtomic(jobPath, JSON.stringify(job, null, 2));
  await writeAtomic(controlPath, JSON.stringify({
    protocol: "qianwen-director/1",
    nonce: `${Date.now()}-${process.pid}`,
    action: "play",
    jobFile: `jobs/${path.basename(jobPath)}`
  }, null, 2));
  return {mode: "submitted", dataPath, jobPath, controlPath, jobId: job.jobId, durationSec: job.durationSec};
}
