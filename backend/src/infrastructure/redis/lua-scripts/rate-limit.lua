local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])

-- Remove all events outside the sliding window
redis.call("ZREMRANGEBYSCORE", key, "-inf", now - window)

-- Count events currently in the window
local count = redis.call("ZCARD", key)

if count < limit then
  -- Record this event with a unique member (now + random suffix)
  redis.call("ZADD", key, now, now .. "-" .. math.random(1000000))
  -- Expire the key after one window period
  redis.call("EXPIRE", key, math.ceil(window / 1000))
  return 1  -- allowed
end

return 0  -- rate limited
