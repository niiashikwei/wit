package org.shelf.catalog;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.GeneratedValue;
import javax.persistence.GenerationType;
import javax.persistence.Id;
import javax.persistence.Inheritance;
import javax.persistence.InheritanceType;
import javax.persistence.JoinColumn;
import javax.persistence.ManyToOne;

@Entity
@Inheritance(strategy = InheritanceType.TABLE_PER_CLASS)
public class Item {

    @Id
    @GeneratedValue(strategy = GenerationType.TABLE)
    private long id;

    private String title;

    @Column(name = "published_year")
    private int publishedYear;

    @ManyToOne
    @JoinColumn(name = "publisher_id")
    private Publisher publisher;
}
