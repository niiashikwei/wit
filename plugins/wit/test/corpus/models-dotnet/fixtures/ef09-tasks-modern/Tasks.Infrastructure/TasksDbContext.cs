using Microsoft.EntityFrameworkCore;
using Tasks.Domain;

namespace Tasks.Infrastructure;

public sealed class TasksDbContext(DbContextOptions<TasksDbContext> options) : DbContext(options)
{
    public DbSet<TodoList> Lists => Set<TodoList>();
    public DbSet<TodoItem> Items => Set<TodoItem>();
    public DbSet<Label> Labels => Set<Label>();
}
