namespace Library.Model
{
    public class LibraryItem
    {
        public int Id { get; set; }
        public string Title { get; set; }
        public int Year { get; set; }
        public Branch Branch { get; set; }

        public string DisplayTitle => $"{Title} ({Year})";
    }

    public class Book : LibraryItem
    {
        public string Isbn { get; set; }
        public int Pages { get; set; }
    }

    public class Dvd : LibraryItem
    {
        public int Minutes { get; set; }
        public string Region { get; set; }
    }
}
