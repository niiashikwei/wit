namespace ContosoUniversity.Models;

public class Course
{
    public int CourseID { get; set; }
    public string? Title { get; set; }
    public int Credits { get; set; }
    public int DepartmentID { get; set; }
}

public class CourseAssignment
{
    public int InstructorID { get; set; }
    public int CourseID { get; set; }
}

public class Department
{
    public int DepartmentID { get; set; }
    public string? Name { get; set; }
    public decimal Budget { get; set; }
    public DateTime StartDate { get; set; }
    public int? InstructorID { get; set; }
    public byte[]? RowVersion { get; set; }
}

public class Enrollment
{
    public int EnrollmentID { get; set; }
    public int CourseID { get; set; }
    public int StudentID { get; set; }
    public int? Grade { get; set; }
}

public class Instructor
{
    public int ID { get; set; }
    public string LastName { get; set; }
    public string FirstName { get; set; }
    public DateTime? HireDate { get; set; }
    public DateTime? EnrollmentDate { get; set; }
    public string Discriminator { get; set; }
}

public class OfficeAssignment
{
    public int InstructorID { get; set; }
    public string? Location { get; set; }
}
