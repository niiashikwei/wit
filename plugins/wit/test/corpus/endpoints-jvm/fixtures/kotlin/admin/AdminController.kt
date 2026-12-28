package com.example.admin

import kotlinx.coroutines.flow.Flow
import org.springframework.context.event.EventListener
import org.springframework.http.MediaType
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/admin")
@PreAuthorize("hasRole('ADMIN')")
class AdminController(private val users: UserService) {

    @GetMapping("/users")
    suspend fun users(): Flow<User> = users.all()

    @GetMapping("/users/{id:[0-9]+}")
    suspend fun user(@PathVariable id: Long): User = users.one(id)

    @PostMapping("/users/{id}/roles/{role}")
    suspend fun grant(@PathVariable id: Long, @PathVariable role: String) = users.grant(id, role)

    @DeleteMapping("/users/{id}/sessions")
    suspend fun logout(@PathVariable id: Long) = users.logout(id)

    @GetMapping(value = ["/stats"], produces = [MediaType.APPLICATION_JSON_VALUE])
    fun stats(): Map<String, Int> = mapOf("users" to users.count())

    @RequestMapping(path = ["/cache"], method = [RequestMethod.DELETE])
    fun clearCache() = users.clearCache()

    data class Dto(val name: String, val roles: List<String>)

    inner class Audit {
        fun record(what: String) = users.audit(what)
    }

    fun `helper with spaces`(): Dto = Dto("x", emptyList())

    @GetMapping("/after-dto")
    fun afterDto(): Dto = `helper with spaces`()

    @Scheduled(cron = "0 0 * * * *")
    fun nightly() = users.prune()

    @EventListener
    fun onStart(event: org.springframework.boot.context.event.ApplicationReadyEvent) = users.warm()
}
