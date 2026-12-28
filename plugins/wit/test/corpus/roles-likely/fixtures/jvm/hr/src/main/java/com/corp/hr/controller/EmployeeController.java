package com.corp.hr.controller;

import com.corp.hr.dto.EmployeeDto;
import com.corp.hr.service.EmployeeService;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/employees")
public class EmployeeController {
    private final EmployeeService service;

    public EmployeeController(EmployeeService service) {
        this.service = service;
    }

    @GetMapping
    public List<EmployeeDto> list(@RequestParam String department) {
        return service.inDepartment(department);
    }
}
