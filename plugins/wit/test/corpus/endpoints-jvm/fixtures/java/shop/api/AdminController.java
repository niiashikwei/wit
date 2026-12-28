package com.example.shop.api;

import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(ApiPaths.ADMIN)
public class AdminController {

    static final String SETTINGS = "/settings";

    @Value("${admin.token}")
    private String token;

    private final AdminService admin;

    public AdminController(AdminService admin) {
        this.admin = admin;
    }

    @GetMapping(ApiPaths.USERS)
    public List<UserDto> users() {
        return admin.users();
    }

    @GetMapping(ApiPaths.USER_BY_ID)
    public UserDto user(@PathVariable long id) {
        return admin.user(id);
    }

    @PostMapping(ApiPaths.USERS + "/{id}/lock")
    public void lock(@PathVariable long id) {
        admin.lock(id);
    }

    @DeleteMapping(value = ApiPaths.USER_BY_ID)
    public void remove(@PathVariable long id) {
        admin.remove(id);
    }

    @GetMapping("/health")
    public String health() {
        return "ok";
    }

    @PutMapping(SETTINGS)
    public SettingsDto settings(@RequestBody SettingsDto settings) {
        return admin.save(settings);
    }

    // @GetMapping(ApiPaths.LEGACY)
    // public String legacy() { return "gone"; }

    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        admin.sweep();
    }
}

final class ApiPaths {
    static final String ADMIN = "/api/admin";
    static final String USERS = "/users";
    static final String USER_BY_ID = USERS + "/{id}";
    static final String LEGACY = "/legacy-admin";

    private ApiPaths() {
    }
}
