package example.doc;

// @AggregateRoot public class Commented {}
public final class Snippets {
    /* class Blocked implements Entity<Snippets, Id> {} */
    static final String S = "class Quoted implements AggregateRoot<Quoted, Id> {}";
    static final Class<?> C = org.jmolecules.ddd.types.AggregateRoot.class;
}
