package example.billing;

import example.ddd.DomainService;

@DomainService
public class FeeCalculator {
    public long fee(long amount) {
        return amount / 100;
    }
}
