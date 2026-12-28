package com.example.hr;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping({"/api/v1/employees", "/api/v2/employees"})
public class EmployeeController {

    private final EmployeeService employees;

    public EmployeeController(EmployeeService employees) {
        this.employees = employees;
    }

    @GetMapping
    public List<Employee> all() {
        return employees.all();
    }

    @GetMapping("/{id}")
    public Employee one(@PathVariable long id) {
        return employees.one(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Employee hire(@RequestBody Employee e) {
        return employees.hire(e);
    }

    @PutMapping("/{id}")
    public Employee replace(@PathVariable long id, @RequestBody Employee e) {
        return employees.replace(id, e);
    }

    @DeleteMapping("/{id}")
    public void fire(@PathVariable long id) {
        employees.fire(id);
    }
}
