using Microsoft.EntityFrameworkCore;
using ContosoUniversity.Models;

namespace ContosoUniversity.Data;

public class SchoolContext : DbContext
{
    public DbSet<Course> Course => Set<Course>();
    public DbSet<CourseAssignment> CourseAssignment => Set<CourseAssignment>();
    public DbSet<Department> Department => Set<Department>();
    public DbSet<Enrollment> Enrollment => Set<Enrollment>();
    public DbSet<Instructor> Person => Set<Instructor>();
    public DbSet<OfficeAssignment> OfficeAssignment => Set<OfficeAssignment>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseSqlServer("Server=(localdb)\\mssqllocaldb;Database=ContosoUniversity1;Trusted_Connection=True;MultipleActiveResultSets=true");
}
