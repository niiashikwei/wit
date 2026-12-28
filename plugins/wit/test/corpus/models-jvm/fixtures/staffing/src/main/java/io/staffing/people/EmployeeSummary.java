package io.staffing.people;

/** A Spring Data projection: read through a query, never a table. */
public interface EmployeeSummary {

    String getFullName();

    String getEmail();

    DepartmentName getDepartment();

    interface DepartmentName {
        String getName();
    }
}
