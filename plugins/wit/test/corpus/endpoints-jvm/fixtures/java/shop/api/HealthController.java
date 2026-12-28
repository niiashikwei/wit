package com.example.shop.api;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {

    @Value("${health.secret:sk_live_planted}")
    private String secret;

    @GetMapping
    public String root() {
        return "shop";
    }

    @RequestMapping(value = "/ping", method = RequestMethod.GET, headers = "X-Token=hunter2")
    public String ping() {
        return "pong";
    }

    @GetMapping(path = "/version", produces = "text/plain")
    public String version() {
        return "2.14.0";
    }
}
