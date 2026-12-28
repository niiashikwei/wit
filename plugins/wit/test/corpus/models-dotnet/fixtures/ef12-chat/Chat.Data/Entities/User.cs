namespace Chat.Data.Entities;

public class User
{
    public Guid UserId { get; set; }
    public string Handle { get; set; } = "";
    public string Email { get; set; } = "";
    public byte[]? AvatarHash { get; set; }
    public UserProfile? Profile { get; set; }
    public string DisplayName => "@" + Handle;
}

public class UserProfile
{
    public int Id { get; set; }
    public Guid UserId { get; set; }
    public User User { get; set; } = null!;
    public string Bio { get; set; } = "";
    public string? Website { get; set; }
}
