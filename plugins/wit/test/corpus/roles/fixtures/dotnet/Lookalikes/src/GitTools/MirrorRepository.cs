using LibGit2Sharp;

namespace GitTools;

public class MirrorRepository : Repository
{
    public MirrorRepository(string path) : base(path) { }
}
