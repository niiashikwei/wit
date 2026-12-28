package com.example.multi;

import java.util.List;

import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/accounts")
class AccountsApi {

    @GetMapping
    List<String> all() {
        return List.of();
    }

    @PostMapping
    String open() {
        return "opened";
    }
}

@Component
class CardsHelper {

    @GetMapping("/cards")
    List<String> cards() {
        return List.of();
    }
}

@RestController
class CardsApi {

    @GetMapping("/cards/{id}")
    String card(@PathVariable String id) {
        return id;
    }
}
