using MediatR;

namespace Ordering.API.Application.Commands;

public record CreateOrderCommand(string UserId, string Street, string City, string Country, string ZipCode, List<OrderItemDto> OrderItems) : IRequest<bool>;

public record OrderItemDto(int ProductId, string ProductName, decimal UnitPrice, int Units);
