package shop.meta;

public final class Schema {

    // @Entity @Table(name = "ghosts") class Ghost { @Id Long id; }

    /*
     * @Entity
     * @Table(name = "phantoms")
     * public class Phantom { @Id private Long id; }
     */

    public static final String DDL = """
        @Entity
        @Table(name = "spectres")
        class Spectre { @Id Long id; @Column(name = "wail") String wail; }
        CREATE TABLE spectres (id BIGINT PRIMARY KEY, wail TEXT);
        """;

    public static final String HINT = "@Entity @Table(name = \"wraiths\") class Wraith {}";

    private Schema() {
    }
}
