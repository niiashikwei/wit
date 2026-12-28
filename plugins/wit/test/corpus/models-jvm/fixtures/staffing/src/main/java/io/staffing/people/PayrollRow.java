package io.staffing.people;

import java.math.BigDecimal;

public record PayrollRow(Long employeeId, BigDecimal gross, BigDecimal net) {
}
