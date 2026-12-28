package com.example.micronaut;

import io.micronaut.http.annotation.Controller;
import io.micronaut.http.annotation.Delete;
import io.micronaut.http.annotation.Get;
import io.micronaut.http.annotation.Post;

/** A Micronaut controller: the same simple name as Spring's, with none of Spring's mappings. */
@Controller("/hello")
public class HelloController {

    @Get("/")
    public String index() {
        return "Hello";
    }

    @Post("/{name}")
    public String greet(String name) {
        return "Hello " + name;
    }

    @Delete("/{name}")
    public void forget(String name) {
    }
}
