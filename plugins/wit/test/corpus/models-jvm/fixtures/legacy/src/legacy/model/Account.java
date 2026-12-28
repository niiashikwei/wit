package legacy.model;

import javax.persistence.*;

/**
 * Mapped by property access: the annotations are on the getters, so the field names don't matter.
 */
@Entity
@Table(name = "T_ACCOUNT")
public class Account {

    private Long id;
    private String login;
    private String passwordHash;
    private int failedLogins;
    private String cachedDisplay;

    @Id
    @GeneratedValue
    @Column(name = "ACCOUNT_ID")
    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    @Column(name = "LOGIN_NAME", nullable = false)
    public String getLogin() {
        return login;
    }

    public void setLogin(String login) {
        this.login = login;
    }

    @Column(name = "PWD_HASH")
    public String getPasswordHash() {
        return passwordHash;
    }

    public void setPasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    public int getFailedLogins() {
        return failedLogins;
    }

    public void setFailedLogins(int failedLogins) {
        this.failedLogins = failedLogins;
    }

    @Transient
    public String getCachedDisplay() {
        if (cachedDisplay == null) cachedDisplay = login.toUpperCase();
        return cachedDisplay;
    }

    @Transient
    public boolean isLocked() {
        return failedLogins > 5;
    }
}
