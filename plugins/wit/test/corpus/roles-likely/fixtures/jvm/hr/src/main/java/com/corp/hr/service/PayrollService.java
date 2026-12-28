package com.corp.hr.service;

import com.corp.hr.repository.EmployeeRepository;
import org.springframework.stereotype.Service;
import java.math.BigDecimal;

@Service
public class PayrollService {
    private final EmployeeRepository employees;

    public PayrollService(EmployeeRepository employees) {
        this.employees = employees;
    }

    public BigDecimal monthlyCost(String department) {
        return BigDecimal.valueOf(employees.findByDepartmentName(department).size() * 4200L);
    }
}
