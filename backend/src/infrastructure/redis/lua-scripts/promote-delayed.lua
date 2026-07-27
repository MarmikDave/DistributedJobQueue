local delayed_key = KEYS[1]
local stream_prefix = KEYS[2]
local now = tonumber(ARGV[1])
local batch = tonumber(ARGV[2])

local members = redis.call("ZRANGEBYSCORE", delayed_key, "-inf", now, "LIMIT", 0, batch)
local promoted_ids = {}

for _, val in ipairs(members) do
  local removed = redis.call("ZREM", delayed_key, val)
  if removed == 1 then
    -- Split member value by ":"
    -- val format: "jobId:queueId:priority:attempt:maxAttempts"
    local parts = {}
    for part in string.gmatch(val, "[^:]+") do
      table.insert(parts, part)
    end

    local jobId = parts[1]
    local queueId = parts[2]
    local priority = tonumber(parts[3]) or 5
    local attempt = parts[4] or "0"
    local maxAttempts = parts[5] or "3"

    -- Get priority tier
    local tier = "normal"
    if priority <= 3 then
      tier = "high"
    elseif priority >= 8 then
      tier = "low"
    end

    local target_stream = stream_prefix .. ":" .. tier

    redis.call("XADD", target_stream, "*",
      "job_id", jobId,
      "queue_id", queueId,
      "priority", tostring(priority),
      "attempt", attempt,
      "max_attempts", maxAttempts,
      "promoted_at", tostring(now)
    )

    table.insert(promoted_ids, jobId)
  end
end

return promoted_ids
