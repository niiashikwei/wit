namespace Ordering.API.Application.Commands;

using MediatR;

public record CancelOrderCommand(int OrderNumber) : IRequest<bool>;

public class CancelOrderCommandHandler : IRequestHandler<CancelOrderCommand, bool>
{
    public Task<bool> Handle(CancelOrderCommand command, CancellationToken cancellationToken) => Task.FromResult(true);
}
