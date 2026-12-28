package org.shelf.catalog;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.Table;

// @Table(name = "old_books") was the name before the 2019 migration.
@Entity
@Table(name = Book.TABLE)
public class Book extends Item {

    public static final String TABLE = "books";

    static final String ISBN_COLUMN = "isbn_13";

    @Column(name = ISBN_COLUMN, length = 13)
    private String isbn;

    private int pages;
}
