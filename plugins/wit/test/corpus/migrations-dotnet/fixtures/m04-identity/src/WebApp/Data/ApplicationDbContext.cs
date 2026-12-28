using Microsoft.EntityFrameworkCore;
using WebApp.Models;

namespace WebApp.Data;

public class ApplicationDbContext : DbContext
{
    public DbSet<IdentityRole> AspNetRoles => Set<IdentityRole>();
    public DbSet<IdentityRoleClaim> AspNetRoleClaims => Set<IdentityRoleClaim>();
    public DbSet<IdentityUser> AspNetUsers => Set<IdentityUser>();
    public DbSet<IdentityUserClaim> AspNetUserClaims => Set<IdentityUserClaim>();
    public DbSet<IdentityUserLogin> AspNetUserLogins => Set<IdentityUserLogin>();
    public DbSet<IdentityUserRole> AspNetUserRoles => Set<IdentityUserRole>();
    public DbSet<IdentityUserToken> AspNetUserTokens => Set<IdentityUserToken>();
    public DbSet<UserPasskey> UserPasskeys => Set<UserPasskey>();
    public DbSet<UserPreference> UserPreferences => Set<UserPreference>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseSqlServer("Server=(localdb)\\mssqllocaldb;Database=aspnet-WebApp-53bc9b9d-9d6a-45d4-8429-2a2761773502;Trusted_Connection=True;MultipleActiveResultSets=true");
}
