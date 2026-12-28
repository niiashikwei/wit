namespace Tasks.Domain;

public record TodoList
{
    public Guid Id { get; init; }
    public required string Title { get; set; }
    public string[] Tags { get; set; } = [];
    public List<TodoItem> Items { get; init; } = [];
    public DateTimeOffset CreatedAt { get; init; }
    public int ItemCount => Items.Count;
    private string? _cachedTitle;
}
