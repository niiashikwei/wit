package com.example.blog.web;

import java.time.YearMonth;
import java.util.List;

import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.bind.annotation.SessionAttributes;

@Controller
@RequestMapping("/blog")
@SessionAttributes("post")
public class PostController {

    static final String HELP = """
        To add a drafts page, write a handler like this one:

            @GetMapping("/drafts")
            public String drafts(Model model) { ... }

        and give it a template under posts/.
        """;

    private final PostService posts;

    public PostController(PostService posts) {
        this.posts = posts;
    }

    @GetMapping
    public String index(Model model) {
        model.addAttribute("posts", posts.latest(20));
        return "posts/index";
    }

    @GetMapping("/posts/{slug}")
    public String show(@PathVariable String slug, Model model) {
        model.addAttribute("post", posts.bySlug(slug));
        return "posts/show";
    }

    @PostMapping("/posts")
    public String create(@ModelAttribute PostForm form) {
        Post post = posts.create(form);
        return "redirect:/blog/posts/" + post.slug();
    }

    @GetMapping("/posts/{slug}/edit")
    public String edit(@PathVariable String slug, Model model) {
        model.addAttribute("post", posts.bySlug(slug));
        return "posts/edit";
    }

    @PostMapping("/posts/{slug}/edit")
    public String update(@PathVariable String slug, @ModelAttribute PostForm form) {
        posts.update(slug, form);
        return "redirect:/blog/posts/" + slug;
    }

    @PostMapping("/posts/{slug}/delete")
    public String delete(@PathVariable String slug) {
        posts.delete(slug);
        return "redirect:/blog";
    }

    @GetMapping(value = "/feed.xml", produces = "application/rss+xml")
    @ResponseBody
    public String feed() {
        return posts.rss();
    }

    @RequestMapping(value = "/archive/{year}/{month}", method = RequestMethod.GET)
    public String archive(@PathVariable int year, @PathVariable int month, Model model) {
        List<Post> list = posts.in(YearMonth.of(year, month));
        model.addAttribute("posts", list);
        return "posts/archive";
    }
}
