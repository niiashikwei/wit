package com.example.records;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("items")
public class RecordController {

    record Page<T>(List<T> items, int number) {
        Page {
            items = List.copyOf(items);
        }
    }

    sealed interface Shape permits Circle, Square {
    }

    record Circle(double r) implements Shape {
    }

    record Square(double side) implements Shape {
    }

    private final List<String> hidden = List.of("/items/hidden");

    @GetMapping
    public ResponseEntity<Map<String, List<Page<String>>>> all() {
        String[] names = new String[] {"a", "b"};
        Map<String, List<Page<String>>> grouped = List.of(names).stream()
            .collect(Collectors.groupingBy(n -> { return n.substring(0, 1); },
                Collectors.mapping(n -> new Page<>(List.of(n), 0), Collectors.toList())));
        return ResponseEntity.ok(grouped);
    }

    @GetMapping("{id}")
    public String one(@PathVariable String id) {
        Shape s = id.length() > 2 ? new Circle(1) : new Square(2);
        return switch (s) {
            case Circle c -> { yield "circle " + c.r(); }
            case Square q -> { yield "square " + q.side(); }
        };
    }

    @PutMapping("/{id}/")
    public String put(@PathVariable String id, @RequestBody String body) {
        Class<?> type = RecordController.class;
        return type.getSimpleName() + id + body;
    }

    @PostMapping("/bulk")
    public int bulk(@RequestBody List<String> ids) {
        return ids.size();
    }
}
