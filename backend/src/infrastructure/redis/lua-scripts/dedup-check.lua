local key = KEYS[1]
local ikey = ARGV[1]
local now = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local job_id = ARGV[4]
local expiry_score = now + ttl

-- Remove expired entries first
redis.call("ZREMRANGEBYSCORE", key, "-inf", now)

-- Scan for existing idempotency key prefix match
local members = redis.call("ZRANGEBYSCORE", key, now, "+inf")
for _, member in ipairs(members) do
  if string.find(member, ikey .. ":", 1, true) then
    return member
  end
end

-- If no existing entry is found, add the new one
redis.call("ZADD", key, expiry_score, ikey .. ":" .. job_id)
return "NEW"
