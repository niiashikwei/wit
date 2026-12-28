package legacy.model;

@javax.persistence.Entity
@javax.persistence.Table(name = "\"Ledger\"")
public class Ledger {

    @javax.persistence.Id
    private long id;

    @javax.persistence.Column(name = "`order`")
    private int order;

    private String memo, category;

    private byte checksum[];

    @javax.persistence.ManyToOne
    @javax.persistence.JoinColumn(name = "ACCOUNT_ID")
    private Account account;

    public long getId() {
        return id;
    }
}
