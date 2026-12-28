package org.shelf.lending;

public class LoanReport {

    private final long overdue;

    private final long open;

    public LoanReport(long overdue, long open) {
        this.overdue = overdue;
        this.open = open;
    }

    public long overdue() { return overdue; }

    public long open() { return open; }
}
