package com.example.clients;

import java.util.List;

import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.service.annotation.DeleteExchange;
import org.springframework.web.service.annotation.GetExchange;
import org.springframework.web.service.annotation.HttpExchange;
import org.springframework.web.service.annotation.PostExchange;

/** HTTP interface clients: they call endpoints, they don't serve them. */
@HttpExchange("/api/todos")
public interface TodoClient {

    @GetExchange
    List<Todo> all();

    @GetExchange("/{id}")
    Todo one(@PathVariable long id);

    @PostExchange
    Todo add(@RequestBody Todo todo);

    @DeleteExchange("/{id}")
    void remove(@PathVariable long id);
}
