package com.corp.hr.mapper;

import com.corp.hr.dto.EmployeeDto;
import com.corp.hr.entity.Employee;
import javax.annotation.processing.Generated;
import org.springframework.stereotype.Component;

@Generated(
    value = "org.mapstruct.ap.MappingProcessor",
    date = "2026-03-01T10:00:00+0000"
)
@Component
public class EmployeeMapperImpl implements EmployeeMapper {

    @Override
    public EmployeeDto toDto(Employee employee) {
        if ( employee == null ) {
            return null;
        }
        return new EmployeeDto( 0L, null, null );
    }
}
