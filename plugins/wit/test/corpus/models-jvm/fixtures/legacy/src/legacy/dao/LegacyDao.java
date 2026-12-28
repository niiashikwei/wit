package legacy.dao;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;

public class LegacyDao {

    private static final String CREATE_ARCHIVE =
        "CREATE TABLE T_ARCHIVE (ARCHIVE_ID BIGINT PRIMARY KEY, LOGIN_NAME VARCHAR(64))";

    private DataSource ds;

    public LegacyDao(DataSource ds) {
        this.ds = ds;
    }

    public void install() throws SQLException {
        try (Connection c = ds.getConnection(); Statement s = c.createStatement()) {
            s.execute(CREATE_ARCHIVE);
        }
    }
}
