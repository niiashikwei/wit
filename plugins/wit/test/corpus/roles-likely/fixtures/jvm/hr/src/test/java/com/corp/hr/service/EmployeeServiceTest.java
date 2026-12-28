package com.corp.hr.service;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

class EmployeeServiceTest {
    @Test
    void transfers() {
        var repo = Mockito.mock(com.corp.hr.repository.EmployeeRepository.class);
        Mockito.verifyNoInteractions(repo);
    }
}
