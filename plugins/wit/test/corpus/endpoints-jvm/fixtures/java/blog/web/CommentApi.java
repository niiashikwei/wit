package com.example.blog.web;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;

@org.springframework.web.bind.annotation.RestController
@RequestMapping(value = {"/api/comments", "/api/v2/comments"})
@CrossOrigin(origins = "https://blog.example.com")
public class CommentApi {

    private final CommentService comments;

    public CommentApi(CommentService comments) {
        this.comments = comments;
    }

    @GetMapping
    public List<CommentDto> list() {
        return comments.all().stream().map(c -> new CommentDto(c.id(), c.text(), "/api/comments/" + c.id())).toList();
    }

    @PostMapping
    public CommentDto add(@RequestBody CommentDto dto) {
        return comments.add(dto);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable long id) {
        comments.delete(id);
    }

    @GetMapping("/{id}/replies")
    public List<CommentDto> replies(@PathVariable long id) {
        return comments.replies(id);
    }

    public record CommentDto(long id, String text, @JsonProperty("url") String url) {
    }
}
