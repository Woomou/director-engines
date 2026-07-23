if not SERVER then return end

util.AddNetworkString("qwd_event")
util.AddNetworkString("qwd_sync_entities")

local ROOT = "qianwen_director"
local CONTROL_FILE = ROOT .. "/control.json"
local STATUS_FILE = ROOT .. "/status.json"
local PROCESSED_FILE = ROOT .. "/processed_nonce.txt"
local actors, props = {}, {}
local active, lastNonce = nil, file.Read(PROCESSED_FILE, "DATA") or ""

local function vec(t)
  t = t or {}
  return Vector(tonumber(t.x) or 0, tonumber(t.y) or 0, tonumber(t.z) or 0)
end

local function ang(t)
  t = t or {}
  return Angle(tonumber(t.pitch) or 0, tonumber(t.yaw) or 0, tonumber(t.roll) or 0)
end

local function status(state, extra)
  local out = extra or {}
  out.protocol = "qianwen-director/1"
  out.state = state
  out.updatedAt = os.time()
  if active then
    out.jobId = active.job.jobId
    out.sceneId = active.job.sceneId
    out.elapsedSec = CurTime() - active.startedAt
    out.durationSec = active.job.durationSec
  end
  file.CreateDir(ROOT)
  file.Write(STATUS_FILE, util.TableToJSON(out, true))
end

local function broadcast(event)
  net.Start("qwd_event")
  net.WriteString(util.TableToJSON(event, false))
  net.Broadcast()
end

local function removeAll()
  for _, registry in ipairs({actors, props}) do
    for _, entity in pairs(registry) do if IsValid(entity) then entity:Remove() end end
  end
  actors, props = {}, {}
  broadcast({type = "scene_reset"})
end

local function applyTransform(entity, transform)
  entity:SetPos(vec(transform))
  entity:SetAngles(ang(transform))
end

local function setSequence(entity, event)
  local wanted = event.sequence
  if not wanted or wanted == "" then
    local map = {idle = "idle_all_01", stand = "idle_all_01", sit = "sit", walk = "walk_all", run = "run_all"}
    wanted = map[string.lower(event.action or "idle")] or event.action
  end
  local id = entity:LookupSequence(wanted or "")
  if id and id >= 0 then entity:ResetSequence(id); entity:SetCycle(0); entity:SetPlaybackRate(1) end
end

local handlers = {}
handlers.scene_reset = removeAll
handlers.actor_set = function(event)
  if not event.actorId or not event.model or event.model == "" then return end
  local entity = actors[event.actorId]
  if not IsValid(entity) then
    entity = ents.Create("prop_dynamic")
    if not IsValid(entity) then return end
    entity:SetModel(event.model)
    entity:Spawn()
    entity:SetName("qwd_actor_" .. event.actorId)
    actors[event.actorId] = entity
  end
  applyTransform(entity, event.transform)
  setSequence(entity, event)
  if event.lookAt then entity:SetAngles((vec(event.lookAt) - entity:GetPos()):Angle()) end
end
handlers.prop_set = function(event)
  if not event.propId or not event.model or event.model == "" then return end
  local entity = props[event.propId]
  if not IsValid(entity) then
    entity = ents.Create("prop_physics")
    if not IsValid(entity) then return end
    entity:SetModel(event.model)
    entity:Spawn()
    entity:SetName("qwd_prop_" .. event.propId)
    props[event.propId] = entity
  end
  applyTransform(entity, event.transform)
  local physics = entity:GetPhysicsObject()
  if IsValid(physics) then physics:EnableMotion(false) end
end
handlers.camera_set = function(event)
  local target = actors[event.target or ""]
  if IsValid(target) then
    local center = target:WorldSpaceCenter()
    event.targetPosition = {x = center.x, y = center.y, z = center.z}
  end
  broadcast(event)
end
handlers.dialogue = broadcast
handlers.shot_begin = broadcast
handlers.shot_end = broadcast

local function finish(reason)
  if not active then return end
  broadcast({type = "record_stop", recording = active.job.recording})
  for _, ply in ipairs(player.GetAll()) do
    ply:SetNoDraw(false)
    ply:Freeze(false)
  end
  status(reason or "completed", {finishedAt = os.time()})
  active = nil
end

local function startJob(job)
  removeAll()
  for _, ply in ipairs(player.GetAll()) do
    ply:SetNoDraw(true)
    ply:Freeze(true)
  end
  active = {job = job, startedAt = CurTime(), nextEvent = 1}
  broadcast({type = "record_start", recording = job.recording, durationSec = job.durationSec})
  status("playing", {startedAt = os.time()})
  print("[Qianwen Director] Started " .. tostring(job.jobId))
end

local function processControl()
  local raw = file.Read(CONTROL_FILE, "DATA")
  if not raw then return end
  local control = util.JSONToTable(raw)
  if not control or not control.nonce or control.nonce == lastNonce then return end
  lastNonce = control.nonce
  file.CreateDir(ROOT)
  file.Write(PROCESSED_FILE, lastNonce)
  if control.action == "stop" then finish("stopped"); return end
  if control.action ~= "play" or not control.jobFile then return end
  local jobRaw = file.Read(ROOT .. "/" .. control.jobFile, "DATA")
  local job = jobRaw and util.JSONToTable(jobRaw) or nil
  if not job or not istable(job.events) then status("error", {error = "invalid job file"}); return end
  startJob(job)
end

hook.Add("Think", "qwd_timeline", function()
  if not active then return end
  local elapsed = CurTime() - active.startedAt
  while active and active.nextEvent <= #active.job.events do
    local event = active.job.events[active.nextEvent]
    if (tonumber(event.atSec) or 0) > elapsed then break end
    local handler = handlers[event.type]
    if handler then handler(event) else broadcast(event) end
    active.nextEvent = active.nextEvent + 1
  end
  if active and elapsed >= (tonumber(active.job.durationSec) or 0) then finish("completed") end
end)

timer.Create("qwd_control_poll", 0.25, 0, processControl)
timer.Create("qwd_status_tick", 1, 0, function() if active then status("playing") end end)
hook.Add("ShutDown", "qwd_shutdown", function() if active then finish("stopped") end end)
concommand.Add("qwd_stop", function(ply) if IsValid(ply) and not ply:IsAdmin() then return end; finish("stopped") end)
status("idle")
