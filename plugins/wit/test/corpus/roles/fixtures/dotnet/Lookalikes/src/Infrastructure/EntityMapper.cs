namespace Infrastructure;

public class EntityMapper<TEntity>
    where TEntity : Entity, IAggregateRoot
{
    public object ToRow(TEntity entity) => entity;
}
