package vcs;

import java.io.File;
import java.io.IOException;

import org.eclipse.jgit.internal.storage.file.FileRepository;

public class MirrorRepository extends FileRepository {
    public MirrorRepository(File gitDir) throws IOException {
        super(gitDir);
    }
}
