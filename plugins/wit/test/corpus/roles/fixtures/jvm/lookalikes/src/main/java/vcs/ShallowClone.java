package vcs;

import org.eclipse.jgit.lib.BaseRepositoryBuilder;
import org.eclipse.jgit.lib.Repository;

public abstract class ShallowClone extends Repository {
    protected ShallowClone(BaseRepositoryBuilder<?, ?> options) {
        super(options);
    }
}
