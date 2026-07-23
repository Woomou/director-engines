if not CLIENT then return end

local camera, subtitle, pendingCapture, frameRecording = nil, nil, nil, nil

local function asVec(t)
  t = t or {}
  return Vector(tonumber(t.x) or 0, tonumber(t.y) or 0, tonumber(t.z) or 0)
end

local function resolveTarget(id)
  if not id or id == "" then return nil end
  local found = ents.FindByName("qwd_actor_" .. id)
  return IsValid(found[1]) and found[1] or nil
end

local function presetPosition(event, target)
  local center = IsValid(target) and target:WorldSpaceCenter() or
    (event.targetPosition and asVec(event.targetPosition) or Vector(0, 0, 64))
  local presets = {
    closeup = Vector(-85, 0, 10), medium = Vector(-160, 0, 20), wide = Vector(-300, 0, 55),
    over_shoulder = Vector(-120, 45, 15), low = Vector(-145, 0, -25), high = Vector(-170, 0, 100)
  }
  local offset = presets[event.preset or "medium"] or presets.medium
  return center + offset, center
end

net.Receive("qwd_event", function()
  local event = util.JSONToTable(net.ReadString() or "")
  if not event then return end
  if event.type == "scene_reset" then camera, subtitle = nil, nil end
  if event.type == "scene_end" then camera, subtitle = nil, nil end
  if event.type == "camera_set" then
    local target = resolveTarget(event.target)
    local origin, look = presetPosition(event, target)
    local from = event.from and asVec(event.from) or origin
    local to = event.to and asVec(event.to) or from
    if event.movement == "slow_push_in" and not event.to then
      to = LerpVector(0.35, from, look)
    elseif event.movement == "pull_out" and not event.to then
      to = from + (from - look):GetNormalized() * 100
    end
    camera = {startedAt = CurTime(), duration = tonumber(event.durationSec) or 1, from = from, to = to,
      target = event.target, fallbackLook = look, fov = tonumber(event.fov) or 75}
  elseif event.type == "dialogue" then
    subtitle = {text = tostring(event.text or ""), actorId = event.actorId, untilAt = CurTime() + (tonumber(event.durationSec) or 2)}
    if event.audio and event.audio ~= "" then surface.PlaySound(event.audio) end
  elseif event.type == "record_start" then
    local r = event.recording or {}
    if r.mode == "demo" then RunConsoleCommand("record", r.name or "qwd_scene") end
    if r.mode == "startmovie" then
      RunConsoleCommand("host_framerate", tostring(tonumber(r.fps) or 30))
      RunConsoleCommand("startmovie", r.name or "qwd_scene", r.codec or "jpeg")
    end
    if r.mode == "video" then
      local name = tostring(r.name or "qwd_scene"):gsub("[^%w_-]", "_")
      local folder = "qianwen_director/renders/" .. name
      file.CreateDir("qianwen_director")
      file.CreateDir("qianwen_director/renders")
      file.CreateDir(folder)
      local old = file.Find(folder .. "/*.jpg", "DATA")
      for _, filename in ipairs(old or {}) do file.Delete(folder .. "/" .. filename) end
      frameRecording = {name = name, folder = folder, frame = 0, fps = tonumber(r.fps) or 30}
      RunConsoleCommand("host_framerate", tostring(frameRecording.fps))
    end
  elseif event.type == "record_stop" then
    local r = event.recording or {}
    if r.mode == "demo" then RunConsoleCommand("stop") end
    if r.mode == "startmovie" then
      RunConsoleCommand("endmovie")
      RunConsoleCommand("host_framerate", "0")
    end
    if r.mode == "video" then
      frameRecording = nil
      RunConsoleCommand("host_framerate", "0")
    end
  elseif event.type == "capture_frame" then
    pendingCapture = tostring(event.name or ("frame_" .. os.time()))
  end
end)

hook.Add("PostRender", "qwd_capture_frame", function()
  if frameRecording and camera then
    local pixels = render.Capture({
      format = "jpeg",
      quality = 92,
      x = 0,
      y = 0,
      w = ScrW(),
      h = ScrH(),
      alpha = false
    })
    if pixels then
      file.Write(frameRecording.folder .. "/" .. string.format("%06d.jpg", frameRecording.frame), pixels)
      frameRecording.frame = frameRecording.frame + 1
    end
  end
  if not pendingCapture then return end
  file.CreateDir("qianwen_director")
  file.CreateDir("qianwen_director/captures")
  local pixels = render.Capture({
    format = "png",
    x = 0,
    y = 0,
    w = ScrW(),
    h = ScrH(),
    alpha = false
  })
  if pixels then
    file.Write("qianwen_director/captures/" .. pendingCapture .. ".png", pixels)
  end
  pendingCapture = nil
end)

hook.Add("CalcView", "qwd_camera", function(ply, pos, angles, fov)
  if not camera then return end
  local t = math.Clamp((CurTime() - camera.startedAt) / math.max(camera.duration, 0.001), 0, 1)
  t = t * t * (3 - 2 * t)
  local origin = LerpVector(t, camera.from, camera.to)
  local target = resolveTarget(camera.target)
  local look = IsValid(target) and target:WorldSpaceCenter() or camera.fallbackLook
  return {origin = origin, angles = (look - origin):Angle(), fov = camera.fov, drawviewer = false}
end)

hook.Add("HUDShouldDraw", "qwd_cinematic_hud", function(name)
  if not camera then return end
  if name == "CHudGMod" or name == "CHudHealth" or name == "CHudBattery" or
    name == "CHudAmmo" or name == "CHudSecondaryAmmo" or name == "CHudCrosshair" or
    name == "CHudWeaponSelection" then
    return false
  end
end)

hook.Add("HUDPaint", "qwd_subtitles", function()
  if not subtitle then return end
  if CurTime() >= subtitle.untilAt then subtitle = nil; return end
  draw.SimpleTextOutlined(subtitle.text, "Trebuchet24", ScrW() / 2, ScrH() * 0.84,
    color_white, TEXT_ALIGN_CENTER, TEXT_ALIGN_CENTER, 2, Color(0, 0, 0, 220))
end)
