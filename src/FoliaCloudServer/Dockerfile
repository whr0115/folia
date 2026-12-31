FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Directory.Build.props Directory.Packages.props ./
COPY src/FoliaCloudServer ./src/FoliaCloudServer
RUN dotnet publish src/FoliaCloudServer/FoliaCloudServer.csproj -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish ./
ENV ASPNETCORE_URLS=http://0.0.0.0:8080 \
    FOLIA_DB_PATH=/data/folia-sync.db \
    DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=false
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["dotnet", "FoliaCloudServer.dll"]
