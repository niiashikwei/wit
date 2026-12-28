package legacy.cache;

import com.legacy.annotations.Entity;
import com.legacy.annotations.Field;
import javax.persistence.Transient;

/** The in-house cache's own @Entity: a cache region, not a table. */
@Entity(region = "accounts")
public class CachedAccount {

    @Field
    private long id;

    @Field
    private String login;

    @Transient
    private long loadedAt;
}
