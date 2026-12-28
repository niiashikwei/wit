using System.ComponentModel.DataAnnotations.Schema;

namespace Widgets.Model
{
    public class Widget
    {
        public int Id { get; set; }

        public string Name { get; set; } = "a;b{c}";

        [Column("名前")] public string Label { get; set; }

        private int _count;
        public int Count { get => _count; set => _count = value; }

        public string Lower { get { return Name.ToLowerInvariant(); } }

        public List<string> Aliases { get; set; } = new();

        protected internal string Secret { get; set; }

        public virtual string Notes { get; protected set; }

        public static Widget Empty { get; set; } = new();

        public T Get<T>() where T : class => default!;

        public class Inner
        {
            public int Depth { get; set; }
        }
    }

    public class Größe
    {
        public int Id { get; set; }
        public decimal Wert { get; set; }
        public string Einheit { get; set; }
    }

    public class @event
    {
        public int Id { get; set; }
        public string @class { get; set; }
    }
}
