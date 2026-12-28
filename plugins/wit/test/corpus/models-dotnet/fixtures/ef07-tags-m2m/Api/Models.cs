using HotChocolate.Types;
using Publishing.Domain;

namespace Publishing.Api;

public class TagCloudItem
{
    public string Name { get; set; } = "";
    public int Count { get; set; }
}

public record ArticleListItem(int Id, string Title, IReadOnlyList<string> Tags);

public class TagType : ObjectType<Tag>
{
    protected override void Configure(IObjectTypeDescriptor<Tag> descriptor)
    {
        descriptor.Field(t => t.Name).Type<StringType>();
    }
}
