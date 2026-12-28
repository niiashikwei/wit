package com.example.gateway;

import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.reactive.function.client.WebClient;

@RestController
public class ProxyController {

    private static final String HEALTH = "/proxy/health";

    private final RestTemplate rest = new RestTemplate();
    private final WebClient web = WebClient.create();

    @RequestMapping("/proxy/**")
    public ResponseEntity<byte[]> proxy(HttpEntity<byte[]> body) {
        return rest.exchange("http://legacy.internal/{path}", HttpMethod.POST, body, byte[].class, "x");
    }

    @GetMapping("/files/{*path}")
    public String file(@PathVariable String path) {
        return web.method(HttpMethod.GET).uri("http://files.internal/api/raw/" + path).retrieve().bodyToMono(String.class).block();
    }

    String healthPath() {
        return HEALTH;
    }
}
