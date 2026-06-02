-- Minimal Garry's Mod bridge for Qianwen Director Engine.
-- Put this file inside a GMod addon, for example:
-- garrysmod/addons/qianwen_director/lua/autorun/server/qianwen_director.lua

if SERVER then
  util.AddNetworkString("qianwen_director_dialogue")
end

local QUEUE_FILE = "qianwen_director/inbox.jsonl"
local CURSOR_FILE = "qianwen_director/cursor.txt"

local function read_cursor()
  local raw = file.Read(CURSOR_FILE, "DATA")
  return tonumber(raw or "0") or 0
end

local function write_cursor(n)
  file.CreateDir("qianwen_director")
  file.Write(CURSOR_FILE, tostring(n))
end

local function log_command(command)
  print("[qianwen_director] " .. util.TableToJSON(command, false))
end

local function handle_spawn_actor(command)
  if not SERVER then return end
  if not command.model or command.model == "" then
    log_command(command)
    return
  end

  local ent = ents.Create("prop_dynamic")
  if not IsValid(ent) then return end
  ent:SetModel(command.model)
  local pos = command.position or {}
  ent:SetPos(Vector(tonumber(pos.x) or 0, tonumber(pos.y) or 0, tonumber(pos.z) or 0))
  ent:Spawn()
  ent:SetName("qw_actor_" .. tostring(command.actorId or "unknown"))
end

local function handle_set_prop_state(command)
  if not SERVER then return end
  if not command.model or command.model == "" then
    log_command(command)
    return
  end

  local ent = ents.Create("prop_physics")
  if not IsValid(ent) then return end
  ent:SetModel(command.model)
  local pos = command.position or {}
  ent:SetPos(Vector(tonumber(pos.x) or 0, tonumber(pos.y) or 0, tonumber(pos.z) or 0))
  ent:Spawn()
  ent:SetName("qw_prop_" .. tostring(command.propId or "unknown"))
end

local function handle_set_camera(command)
  -- Camera motion should be expanded here with your preferred camera addon or scripted camera entity.
  log_command(command)
end

local function handle_play_dialogue(command)
  if SERVER then
    PrintMessage(HUD_PRINTTALK, tostring(command.text or ""))
  end
  log_command(command)
end

local handlers = {
  spawn_actor = handle_spawn_actor,
  set_prop_state = handle_set_prop_state,
  set_camera = handle_set_camera,
  play_dialogue = handle_play_dialogue,
  shot_begin = log_command,
  shot_end = log_command
}

local function process_queue()
  local raw = file.Read(QUEUE_FILE, "DATA")
  if not raw or raw == "" then return end

  local cursor = read_cursor()
  local offset = 0

  for line in string.gmatch(raw, "([^\n]*)\n?") do
    if line ~= "" then
      offset = offset + #line + 1
      if offset > cursor then
        local command = util.JSONToTable(line)
        if command and command.type then
          local handler = handlers[command.type] or log_command
          handler(command)
        end
      end
    end
  end

  write_cursor(#raw)
end

timer.Create("qianwen_director_queue_poll", 1, 0, process_queue)

concommand.Add("qianwen_director_process", function()
  process_queue()
end)

