# escape=`
FROM mcr.microsoft.com/powershell:lts-nanoserver-ltsc2022 AS shell
RUN pwsh -Command Write-Output 'one'; `
FROM shell AS hidden
RUN pwsh -Command Write-Output 'done'
FROM shell AS shown
