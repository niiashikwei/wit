package com.corp.hr.repository;

import com.corp.hr.entity.Department;
import java.util.Optional;

public class StubDepartmentRepository {
    public Optional<Department> findById(Long id) {
        return Optional.of(new Department());
    }
}
