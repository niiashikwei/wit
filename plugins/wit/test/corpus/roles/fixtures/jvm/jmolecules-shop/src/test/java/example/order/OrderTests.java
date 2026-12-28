package example.order;

import org.jmolecules.ddd.types.AggregateRoot;
import org.jmolecules.ddd.types.Identifier;
import org.junit.jupiter.api.Test;

class OrderTests {
    record Id(String v) implements Identifier {}

    static class TestAggregate implements AggregateRoot<TestAggregate, Id> {
        public Id getId() {
            return new Id("x");
        }
    }

    @Test
    void adds() {}
}
