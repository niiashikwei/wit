package org.shelf.catalog;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.Table;

@Entity
@Table(name = "dvds")
public class Dvd extends Item {

    @Column(name = "runtime_minutes")
    private int runtime;

    private String region;
}
