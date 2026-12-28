package com.corp.hr.mapper;

import com.corp.hr.dto.EmployeeDto;
import com.corp.hr.entity.Employee;
import org.mapstruct.Mapper;

@Mapper(componentModel = "spring")
public interface EmployeeMapper {
    EmployeeDto toDto(Employee employee);
}
