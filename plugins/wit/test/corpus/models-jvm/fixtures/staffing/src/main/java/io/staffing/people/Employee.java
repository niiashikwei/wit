package io.staffing.people;

import jakarta.persistence.*;

import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "employees")
@Inheritance(strategy = InheritanceType.JOINED)
public class Employee {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "employee_id")
    private Long id;

    @Column(name = "full_name", nullable = false)
    private String fullName;

    private String email;

    @Column(name = "hired_on")
    private LocalDate hiredOn;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "department_id")
    private Department department;

    @ManyToOne
    private Employee mentor;

    @OneToMany(mappedBy = "mentor")
    private List<Employee> mentees = new ArrayList<>();

    @OneToOne(mappedBy = "holder")
    private Badge badge;

    @Transient
    private Duration tenure;

    protected Employee() {
    }

    public Employee(String fullName, String email) {
        this.fullName = fullName;
        this.email = email;
        this.hiredOn = LocalDate.now();
    }

    public Duration tenure() {
        if (tenure == null) tenure = Duration.between(hiredOn.atStartOfDay(), LocalDate.now().atStartOfDay());
        return tenure;
    }
}
