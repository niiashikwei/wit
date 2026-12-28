package com.example.misc;

import java.util.HashMap;
import java.util.Map;

import org.springframework.web.bind.annotation.RestController;

/** Methods and annotations whose names only look like Spring's mappings. */
@RestController
public class Routing {

    private final Map<String, String> routes = new HashMap<>();

    @GetMappingDoc("/doc-only")
    public String documented() {
        return "doc";
    }

    @Get("/micronaut-style")
    public String get() {
        return "get";
    }

    public void requestMapping(String path) {
        routes.put(path, "any");
    }

    public void register() {
        requestMapping("/registered");
        getMapping("/also-registered");
    }

    private void getMapping(String path) {
        routes.put(path, "GET");
    }
}

@interface GetMappingDoc {
    String value();
}

@interface Get {
    String value();
}
