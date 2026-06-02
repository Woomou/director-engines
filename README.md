# Director Engines

这个目录是“剧本端 -> 引擎端”的最小适配层。剧本端只需要产出统一的 `Scene IR` JSON，不直接关心 GMod、VRChat 或后续其它引擎的控制细节。

## 目录

- `run-engine.mjs`: 统一调用入口。
- `examples/shot-ir.sample.json`: 剧本拆解后的示例镜头 IR。
- `gmod/`: Garry's Mod 适配器。当前通过写入命令队列文件，让 GMod addon 读取执行。
- `vrchat/`: VRChat 适配器。当前通过 OSC 向 VRChat 发送 Chatbox 和 Avatar Parameter。

## 统一调用

```bash
node director-engines/run-engine.mjs \
  --engine gmod \
  --input director-engines/examples/shot-ir.sample.json \
  --dry-run
```

```bash
node director-engines/run-engine.mjs \
  --engine vrchat \
  --input director-engines/examples/shot-ir.sample.json \
  --dry-run
```

去掉 `--dry-run` 后会执行对应 adapter 的真实输出。

## Scene IR 约定

上层只提交类似这样的结构：

```json
{
  "sceneId": "scene_001",
  "title": "办公室争执",
  "beats": [
    {
      "shotId": "shot_001",
      "durationSec": 6,
      "dialogue": "你真的确定要这么做吗？",
      "camera": {
        "preset": "medium",
        "target": "actor_a",
        "movement": "slow_push_in"
      },
      "actors": [
        {
          "id": "actor_a",
          "role": "lead",
          "emotion": "nervous",
          "action": "sit"
        }
      ],
      "props": [
        {
          "id": "phone",
          "state": "screen_on"
        }
      ]
    }
  ]
}
```

## GMod 当前调用方式

GMod adapter 会把 IR 编译为命令队列 JSONL：

```bash
GMOD_DIRECTOR_QUEUE="$HOME/Library/Application Support/Steam/steamapps/common/GarrysMod/garrysmod/data/qianwen_director/inbox.jsonl" \
node director-engines/run-engine.mjs --engine gmod --input director-engines/examples/shot-ir.sample.json
```

然后把 `gmod/lua/qianwen_director.lua` 放进 GMod addon 中，让游戏内 Lua 读取队列并执行。当前 Lua 文件是最小桥接骨架，真实项目里可以逐步补 `spawn_actor`、`set_camera`、`play_dialogue`、`set_prop_state` 等命令的具体实现。

## VRChat 当前调用方式

VRChat adapter 默认向本机 `127.0.0.1:9000` 发送 OSC：

```bash
VRCHAT_OSC_HOST=127.0.0.1 \
VRCHAT_OSC_PORT=9000 \
node director-engines/run-engine.mjs --engine vrchat --input director-engines/examples/shot-ir.sample.json
```

目前会发送：

- `/chatbox/input`: 镜头对白。
- `/avatar/parameters/<name>`: 由 `vrchat.parameterMap` 映射出来的动作、情绪、镜头触发参数。

VRChat 的外部控制能力依赖你自己的 Avatar/World 预先暴露参数。它不能像 GMod 一样任意生成世界对象，所以 adapter 会按能力降级。

