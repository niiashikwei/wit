package com.corp.hr.entity;

import jakarta.persistence.*;

@Entity
public class Department {
    @Id
    @GeneratedValue
    private Long id;
    private String name;
    private String costCentre;
}
