namespace Blogging.Dtos;

public record BlogDto(int BlogId, string Url);

public class PostSummary
{
    public int PostId { get; set; }
    public string Title { get; set; } = "";
}
