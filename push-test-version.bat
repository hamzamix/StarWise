@echo off
REM StarWise Push Test Version to Docker Hub
REM This script pushes only the :1.1.9test6 tag to Docker Hub

echo ============================================
echo    Push Test Version to Docker Hub
echo ============================================
echo.

REM Login to Docker Hub (you may need to login first)
echo [Step 1] Checking Docker login status...
docker info | findstr "Username" >nul
if %ERRORLEVEL% NEQ 0 (
    echo Please login to Docker Hub first:
    echo docker login
    pause
    exit /b 1
)

REM Push ONLY the test version
echo [Step 2] Pushing test version to Docker Hub...
docker push hamzamix/starwise:1.1.9test6

echo.
echo ============================================
echo    Push Complete!
echo ============================================
echo.
echo Version 1.1.9test6 has been pushed to Docker Hub
echo.
echo Your production application can now be updated to test the new version.
echo.
echo To test on production:
echo 1. Update your production docker-compose.yml to use hamzamix/starwise:1.1.9test6
echo.
echo To rollback if needed:
echo 1. Use the previous working version tag
echo 2. Or use the rollback scripts
echo.

pause