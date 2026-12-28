package com.corp.hr.entity;

import jakarta.persistence.*;
import java.time.LocalDate;

@Entity
public class Employee {
    @Id
    @GeneratedValue
    private Long id;
    private String name;
    private LocalDate hiredOn;

    @ManyToOne
    private Department department;

    public void transferTo(Department d) {
        this.department = d;
    }
}
