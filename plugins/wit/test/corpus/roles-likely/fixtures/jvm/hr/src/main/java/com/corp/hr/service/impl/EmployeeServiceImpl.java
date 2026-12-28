package com.corp.hr.service.impl;

import com.corp.hr.dto.EmployeeDto;
import com.corp.hr.mapper.EmployeeMapper;
import com.corp.hr.repository.DepartmentRepository;
import com.corp.hr.repository.EmployeeRepository;
import com.corp.hr.service.EmployeeService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;

@Service
@Transactional
public class EmployeeServiceImpl implements EmployeeService {
    private final EmployeeRepository employees;
    private final DepartmentRepository departments;
    private final EmployeeMapper mapper;

    public EmployeeServiceImpl(EmployeeRepository employees, DepartmentRepository departments, EmployeeMapper mapper) {
        this.employees = employees;
        this.departments = departments;
        this.mapper = mapper;
    }

    @Override
    public List<EmployeeDto> inDepartment(String department) {
        return employees.findByDepartmentName(department).stream().map(mapper::toDto).toList();
    }

    @Override
    public void transfer(long employeeId, long departmentId) {
        var e = employees.findById(employeeId).orElseThrow();
        e.transferTo(departments.findById(departmentId).orElseThrow());
    }
}
