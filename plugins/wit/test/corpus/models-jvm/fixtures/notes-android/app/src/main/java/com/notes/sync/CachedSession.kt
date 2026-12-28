package com.notes.sync

import org.springframework.data.annotation.Id
import org.springframework.data.redis.core.RedisHash

@RedisHash("sessions")
class CachedSession(@Id val id: String, val user: String)
