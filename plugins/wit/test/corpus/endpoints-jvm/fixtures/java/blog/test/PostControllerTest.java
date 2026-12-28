package com.example.blog.test;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.blog.web.PostController;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(PostController.class)
class PostControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestRestTemplate restTemplate;

    @Test
    void showsAPost() throws Exception {
        mockMvc.perform(get("/blog/posts/{slug}", "hello")).andExpect(status().isOk());
    }

    @Test
    void createsAPost() throws Exception {
        mockMvc.perform(post("/blog/posts").param("title", "Hi")).andExpect(status().is3xxRedirection());
    }

    @Test
    void deletesNothingByGet() throws Exception {
        mockMvc.perform(delete("/blog/posts/{slug}", "hello")).andExpect(status().isMethodNotAllowed());
    }

    @Test
    void listsComments() {
        restTemplate.getForEntity("/api/comments", String.class);
    }
}
