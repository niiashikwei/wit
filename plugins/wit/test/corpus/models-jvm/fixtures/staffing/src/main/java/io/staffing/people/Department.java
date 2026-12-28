package io.staffing.people;

import jakarta.persistence.*;

import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "departments")
public class Department {

    @Id
    @GeneratedValue
    private Long id;

    @Column(unique = true)
    private String code;

    private String name;

    @ManyToOne
    @JoinColumn(name = "parent_department_id")
    private Department parent;

    @ManyToOne
    @JoinColumn(name = "head_id")
    private Manager head;

    @OneToMany(mappedBy = "department")
    private List<Employee> staff = new ArrayList<>();
}
