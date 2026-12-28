package io.staffing.people;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class HrService {

    @PersistenceContext
    private EntityManager entityManager;

    private int lookups;

    @Transactional(readOnly = true)
    public List<Employee> byDepartment(String code) {
        lookups++;
        return entityManager
            .createQuery("select e from Employee e where e.department.code = :code", Employee.class)
            .setParameter("code", code)
            .getResultList();
    }
}
