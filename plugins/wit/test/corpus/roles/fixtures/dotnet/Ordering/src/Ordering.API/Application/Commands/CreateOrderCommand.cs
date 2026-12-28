namespace Ordering.API.Application.Commands;

using MediatR;

public record CreateOrderCommand(string UserId, string City, string Street) : IRequest<bool>;
