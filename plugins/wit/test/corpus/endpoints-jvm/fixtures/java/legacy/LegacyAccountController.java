package com.example.legacy;

import static org.springframework.web.bind.annotation.RequestMethod.*;

import java.util.List;

import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * Accounts, Spring 3 style.
 *
 * @see org.springframework.web.bind.annotation.RequestMapping
 */
@Controller
@RequestMapping("/account")
public class LegacyAccountController {

    private final AccountManager accounts;

    public LegacyAccountController(AccountManager accounts) {
        this.accounts = accounts;
    }

    @RequestMapping(method = RequestMethod.GET)
    public String list(Model model) {
        model.addAttribute("accounts", accounts.all());
        return "account/list";
    }

    @RequestMapping(value = "/{id}", method = RequestMethod.GET)
    public String show(@PathVariable("id") Long id, Model model) {
        model.addAttribute("account", accounts.find(id));
        return "account/show";
    }

    @RequestMapping(value="/{id}",method=RequestMethod.POST)
    public String save(@PathVariable("id") Long id, Account account) {
        accounts.save(id, account);
        return "redirect:/account/" + id;
    }

    @RequestMapping(value = "/search", method = { RequestMethod.GET, RequestMethod.HEAD })
    public String search(@RequestParam String q, Model model) {
        List<Account> found = accounts.search(q);
        model.addAttribute("accounts", found);
        return "account/list";
    }

    @RequestMapping(params = "export")
    public String export(Model model) {
        model.addAttribute("rows", accounts.export());
        return "account/csv";
    }

    @RequestMapping(value = "/{id}/close", method = DELETE)
    public String close(@PathVariable("id") Long id) {
        accounts.close(id);
        return "redirect:/account";
    }

    /* @RequestMapping(value = "/old", method = RequestMethod.GET)
    public String old() { return "account/old"; } */
}
