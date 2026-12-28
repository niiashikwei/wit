package tickets.domain;

import tickets.ddd.Kernel;

public class Comment extends Kernel.Entity<Comment.CommentId> {
    private String text;

    public record CommentId(long value) implements Kernel.ValueObject {}
}
