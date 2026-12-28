using Refit;

namespace Banking.Infrastructure.External;

public class CreditScoreService
{
    private readonly ICreditScoreApi _api;

    public CreditScoreService(ICreditScoreApi api) => _api = api;

    public Task<int> ScoreAsync(string nationalId) => _api.GetScore(nationalId);
}
