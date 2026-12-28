package com.example.legacy;

import java.util.List;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

/** The class narrows every mapping to GET; a method-level method is added to it, not put in its place. */
@RestController
@RequestMapping(value = "/reports", method = RequestMethod.GET)
public class ClassMethodController {

    @RequestMapping("/daily")
    public List<String> daily() {
        return List.of("d");
    }

    @RequestMapping("/weekly")
    public List<String> weekly() {
        return List.of("w");
    }

    @PostMapping("/rebuild")
    public void rebuild() {
    }
}
