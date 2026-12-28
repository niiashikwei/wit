package legacy.model;

import javax.persistence.Basic;
import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.Id;
import javax.persistence.Table;

@Entity
@Table(name = "")
public class AuditRecord {

    private static int counter;

    @Id
    private long id;

    @Column(name = "")
    private String actor;

    @Column(name = "WHEN")
    private java.util.Date when;

    @Basic(optional = false)
    private String detail;

    public static int next() {
        return ++counter;
    }
}
