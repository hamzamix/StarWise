@echo off
REM StarWise Build and Migration Testing Script
REM Step 2: Build new version and test database migration

echo ============================================
echo    Build and Test Migration Script
echo ============================================
echo.

REM Stop the current container
echo [Step 1] Stopping current container...
docker-compose down

REM Create a backup of the current data
echo [Step 2] Backing up current data...
docker run --rm -v starwise_db:/data -v "%CD%":/backup alpine tar czf /backup/data-backup-before-migration.tar.gz -C /data .
if %ERRORLEVEL% NEQ 0 (
    echo Warning: Could not create data backup, continuing anyway...
)

REM Build the new version locally
echo [Step 3] Building new version with migration system...
docker build -t hamzamix/starwise:1.1.9test6 .

REM Update docker-compose to use the new image
echo [Step 4] Updating docker-compose.yml to use new image...
sed -i 's/image: hamzamix\/starwise:latest/image: hamzamix\/starwise:1.1.9test6/' docker-compose.yml

REM Start the new version with the existing data volume
echo [Step 5] Starting new version with existing data...
docker-compose up -d

REM Wait a moment for startup
timeout /t 5 /nobreak >nul

REM Check the application logs for migration status
echo [Step 6] Checking migration logs...
docker-compose logs | findstr /i "migration\|database\|error\|success"

REM Show the current status
echo.
echo [Step 7] Application Status:
docker-compose ps

echo.
echo ============================================
echo    Migration Test Results
echo ============================================
echo.
echo Check the logs above for migration status:
echo - Look for "Migration successful" or similar messages
echo - Check if the application is running properly
echo.
echo If migration worked correctly:
echo 1. Visit http://localhost:4000 to verify your data is preserved
echo 2. If everything looks good, run: push-test-version.bat
echo.
echo If there are issues:
echo 1. Check the logs: docker-compose logs
echo 2. You can restore data from: data-backup-before-migration.tar.gz
echo 3. Or rollback with: rollback-to-latest.bat
echo.

pause