import dgram from "node:dgram";

function pad4(buffer) {
  const padding = (4 - (buffer.length % 4)) % 4;
  return padding ? Buffer.concat([buffer, Buffer.alloc(padding)]) : buffer;
}

function oscString(value) {
  return pad4(Buffer.from(`${value}\0`, "utf8"));
}

function oscInt(value) {
  const b = Buffer.alloc(4);
  b.writeInt32BE(Number(value) || 0, 0);
  return b;
}

function oscFloat(value) {
  const b = Buffer.alloc(4);
  b.writeFloatBE(Number(value) || 0, 0);
  return b;
}

function oscMessage(address, args = []) {
  const tags = `,${args.map((arg) => arg.type).join("")}`;
  const parts = [oscString(address), oscString(tags)];
  for (const arg of args) {
    if (arg.type === "s") parts.push(oscString(arg.value));
    else if (arg.type === "i") parts.push(oscInt(arg.value));
    else if (arg.type === "f") parts.push(oscFloat(arg.value));
    else if (arg.type === "T" || arg.type === "F") {
      continue;
    } else {
      throw new Error(`unsupported OSC arg type ${arg.type}`);
    }
  }
  return Buffer.concat(parts);
}

function boolArg(value) {
  return { type: value ? "T" : "F", value: !!value };
}

function parameterAddress(name) {
  return `/avatar/parameters/${String(name).replace(/^\/+/, "")}`;
}

function mappedParam(scene, key) {
  return scene.vrchat?.parameterMap?.[key] || "";
}

function compileBeat(scene, beat) {
  const messages = [];

  if (beat.dialogue) {
    messages.push({
      address: "/chatbox/input",
      args: [
        { type: "s", value: String(beat.dialogue) },
        boolArg(true),
        boolArg(false)
      ],
      reason: `${beat.shotId}: dialogue`
    });
  }

  for (const actor of beat.actors || []) {
    for (const key of [
      `${actor.id}.emotion.${actor.emotion || ""}`,
      `${actor.id}.action.${actor.action || ""}`
    ]) {
      const param = mappedParam(scene, key);
      if (param) {
        messages.push({
          address: parameterAddress(param),
          args: [boolArg(true)],
          reason: `${beat.shotId}: ${key}`
        });
      }
    }
  }

  if (beat.camera?.movement) {
    const param = mappedParam(scene, `camera.${beat.camera.movement}`);
    if (param) {
      messages.push({
        address: parameterAddress(param),
        args: [boolArg(true)],
        reason: `${beat.shotId}: camera.${beat.camera.movement}`
      });
    }
  }

  return messages;
}

function compileScene(scene) {
  return scene.beats.flatMap((beat) => compileBeat(scene, beat));
}

async function sendOsc(messages, host, port) {
  const socket = dgram.createSocket("udp4");
  try {
    for (const message of messages) {
      const packet = oscMessage(message.address, message.args);
      await new Promise((resolve, reject) => {
        socket.send(packet, port, host, (err) => err ? reject(err) : resolve());
      });
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
  } finally {
    socket.close();
  }
}

export async function run(scene, options = {}) {
  const host = process.env.VRCHAT_OSC_HOST || "127.0.0.1";
  const port = Number(process.env.VRCHAT_OSC_PORT || 9000);
  const messages = compileScene(scene);

  if (options.dryRun) {
    return {
      mode: "dry-run",
      host,
      port,
      messageCount: messages.length,
      messages
    };
  }

  await sendOsc(messages, host, port);
  return {
    mode: "sent",
    host,
    port,
    messageCount: messages.length
  };
}

