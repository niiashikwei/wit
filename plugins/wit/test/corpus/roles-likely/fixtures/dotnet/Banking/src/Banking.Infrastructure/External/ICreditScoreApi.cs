using Refit;

namespace Banking.Infrastructure.External;

public interface ICreditScoreApi
{
    [Get("/scores/{nationalId}")]
    Task<int> GetScore(string nationalId);
}
