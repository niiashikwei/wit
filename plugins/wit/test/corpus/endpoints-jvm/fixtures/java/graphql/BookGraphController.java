package com.example.graphql;

import java.util.List;
import java.util.Map;

import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.BatchMapping;
import org.springframework.graphql.data.method.annotation.MutationMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.graphql.data.method.annotation.SchemaMapping;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ResponseBody;

@Controller
public class BookGraphController {

    private final BookRepository books;

    public BookGraphController(BookRepository books) {
        this.books = books;
    }

    @QueryMapping
    public Book bookById(@Argument String id) {
        return books.find(id);
    }

    @MutationMapping
    public Book addBook(@Argument BookInput input) {
        return books.add(input);
    }

    @SchemaMapping(typeName = "Book", field = "author")
    public Author author(Book book) {
        return books.author(book);
    }

    @BatchMapping
    public Map<Book, List<Review>> reviews(List<Book> list) {
        return books.reviews(list);
    }

    @GetMapping("/books/graph-schema")
    @ResponseBody
    public String schema() {
        return books.schema();
    }
}
