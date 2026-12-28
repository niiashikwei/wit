namespace Chat.Data.Entities;

public enum MessageState { Sent, Delivered, Read }

public class Message
{
    public long Id { get; set; }
    public User Sender { get; set; } = null!;
    public User Recipient { get; set; } = null!;
    public string Body { get; set; } = "";
    public DateTimeOffset SentAt { get; set; }
    public MessageState State { get; set; }
    public Channel? Channel { get; set; }
}

public class Channel
{
    public int ChannelId { get; set; }
    public string Name { get; set; } = "";
}

public class Attachment
{
    public int Id { get; set; }
    public long MessageId { get; set; }
    public Message Message { get; set; } = null!;
    public string FileName { get; set; } = "";
    public byte[] Content { get; set; } = [];
    public string ContentType { get; set; } = "application/octet-stream";
}
