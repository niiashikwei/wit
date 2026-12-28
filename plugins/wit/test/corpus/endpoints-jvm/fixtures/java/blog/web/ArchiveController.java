package com.example.blog.web;

import java.util.List;
import java.util.function.Supplier;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/archive")
public class ArchiveController {

    private final ArchiveService archive;

    public ArchiveController(ArchiveService archive) {
        this.archive = archive;
    }

    @GetMapping
    public List<Integer> years() {
        Supplier<List<Integer>> years = () -> {
            if (archive.isEmpty()) {
                return List.of();
            }
            return archive.years();
        };
        return years.get();
    }

    @GetMapping("/{year}")
    public List<PostSummary> year(@PathVariable int year) {
        return archive.year(year);
    }

    /** Admin endpoints live under their own prefix, not the outer controller's. */
    @RestController
    @RequestMapping("/archive-admin")
    public static class Admin {

        private final ArchiveService archive;

        public Admin(ArchiveService archive) {
            this.archive = archive;
        }

        @PostMapping("/rebuild")
        public void rebuild() {
            archive.rebuild();
        }

        @GetMapping("/status")
        public String status() {
            return archive.status();
        }
    }

    static class Helper {
        @GetMapping("/helper")
        String help() {
            return "not an endpoint: Helper is no controller";
        }
    }

    @GetMapping("/latest")
    public PostSummary latest() {
        return new Object() {
            PostSummary pick() {
                return archive.latest();
            }
        }.pick();
    }
}
