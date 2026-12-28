package org.shelf.catalog;

import javax.persistence.EntityManager;
import javax.persistence.criteria.CriteriaBuilder;
import javax.persistence.criteria.CriteriaQuery;
import javax.persistence.criteria.Root;
import java.util.List;

/**
 * Searches the catalogue. Every {@code @Entity} under {@code Item} is searched at once, since the
 * table-per-class hierarchy is queried as a union.
 */
public class ItemSearch {

    private final EntityManager em;

    private String lastTitle;

    public ItemSearch(EntityManager em) {
        this.em = em;
    }

    public List<Item> byTitle(String title) {
        lastTitle = title;
        CriteriaBuilder cb = em.getCriteriaBuilder();
        CriteriaQuery<Item> q = cb.createQuery(Item.class);
        Root<Item> root = q.from(Item.class);
        q.where(cb.equal(root.get("title"), title));
        return em.createQuery(q).getResultList();
    }
}
