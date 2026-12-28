package com.example.intl;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/intl")
public class CatalogController {

    private final Catalog$Store store;

    public CatalogController(Catalog$Store store) {
        this.store = store;
    }

    @GetMapping("/catálogo")
    public List<Item> catálogo() {
        return store.all();
    }

    @GetMapping("/商品/{id}")
    public Item 商品(@PathVariable String id) {
        return store.get(id);
    }

    @PostMapping("/emoji/🚀")
    public void launch() {
        store.launch();
    }

    @GetMapping("/caf\u00e9")
    public String café() {
        return "☕";
    }

    // @GetMapping("/商品/old")
}
