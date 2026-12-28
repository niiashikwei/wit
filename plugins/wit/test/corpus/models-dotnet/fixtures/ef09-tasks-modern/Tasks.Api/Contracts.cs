namespace Tasks.Api;

public record TodoItemDto(int Id, string Note, bool Done);

public readonly record struct Point(int X, int Y);

public sealed class CreateTodoItemCommand
{
    public Guid ListId { get; init; }
    public string Note { get; init; } = "";
}
