package com.acme.store.web;

import javax.validation.constraints.Email;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

public class CustomerForm {

    @NotBlank
    @Email
    @Size(max = 320)
    private String email;

    @Size(max = 80)
    private String displayName;

    private String street;

    private String city;

    public String getEmail() { return email; }

    public void setEmail(String email) { this.email = email; }

    public String getDisplayName() { return displayName; }

    public void setDisplayName(String displayName) { this.displayName = displayName; }
}
