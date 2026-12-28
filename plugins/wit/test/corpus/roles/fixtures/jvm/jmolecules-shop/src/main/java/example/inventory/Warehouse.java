package example.inventory;

import java.util.List;

import org.jmolecules.ddd.annotation.*;

@AggregateRoot
class Warehouse {
    private List<Bin> bins;

    @Entity
    static class Bin {
        private String label;
    }
}
