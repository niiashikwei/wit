package com.corp.hr.service;

import com.corp.hr.dto.EmployeeDto;
import java.util.List;

public interface EmployeeService {
    List<EmployeeDto> inDepartment(String department);

    void transfer(long employeeId, long departmentId);
}
