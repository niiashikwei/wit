package com.acme.catalog;

import java.io.IOException;
import java.io.Writer;

public abstract class AbstractExporter {

    public final void export(Writer out) throws IOException {
        beforeExport(out);
        out.write(format());
        out.flush();
    }

    protected void beforeExport(Writer out) throws IOException {
        throw new UnsupportedOperationException("subclasses that need a header override beforeExport");
    }

    protected abstract String format();
}

class CsvExporter extends AbstractExporter {
    @Override
    protected void beforeExport(Writer out) throws IOException {
        out.write("id,name\n");
    }

    @Override
    protected String format() {
        return "1,widget\n";
    }
}

class JsonExporter extends AbstractExporter {
    @Override
    protected void beforeExport(Writer out) {
        throw new UnsupportedOperationException();
    }

    @Override
    protected String format() {
        throw new UnsupportedOperationException("JSON export is not ready");
    }
}

interface Auditable {
    default void audit(String who) {
        System.out.println("audited by " + who);
    }
}

class LegacyRecord implements Auditable {
    @Override
    public void audit(String who) {
        throw new UnsupportedOperationException("legacy records are not audited");
    }
}
