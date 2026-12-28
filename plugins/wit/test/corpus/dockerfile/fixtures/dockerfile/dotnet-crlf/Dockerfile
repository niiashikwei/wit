FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY . .
RUN dotnet restore \
 && dotnet publish -c Release -o /app
FROM build AS test
RUN dotnet test
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS final
COPY --from=build /app .
ENTRYPOINT ["dotnet", "Api.dll"]
