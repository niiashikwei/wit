using Banking.Domain.ValueObjects;

namespace Banking.Domain.Events;

public sealed record TransferCompleted(TransferId TransferId, DateTimeOffset At);
