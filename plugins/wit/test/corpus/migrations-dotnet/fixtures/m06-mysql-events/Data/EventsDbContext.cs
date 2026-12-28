using Microsoft.EntityFrameworkCore;
using Events.Api.Models;

namespace Events.Api.Data;

public class EventsDbContext : DbContext
{
    public DbSet<Event> Events => Set<Event>();
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<Speaker> Speakers => Set<Speaker>();
    public DbSet<Ticket> Tickets => Set<Ticket>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseMySql("server=localhost;database=events;user=events;password=hunter2");
}
