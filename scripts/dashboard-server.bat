@echo off
REM Oeffnet einen gesicherten Tunnel zum Server und danach das Dashboard.
REM SERVER_IP unten eintragen (wird bei der Einrichtung gesetzt).
set SERVER_IP=SERVER_IP_HIER
start "Trading-Tunnel" /min ssh -i "%USERPROFILE%\.ssh\tradingbot_server" -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -L 8090:127.0.0.1:8090 root@%SERVER_IP%
timeout /t 3 /nobreak >nul
start "" http://127.0.0.1:8090
