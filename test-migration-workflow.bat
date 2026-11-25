@echo off
REM StarWise Migration Testing Workflow
REM Step 1: Deploy from Docker Hub (hamzamix/starwise:latest)

echo ============================================
echo    StarWise Migration Testing Workflow
echo ============================================
echo.

REM Step 1: Pull latest from Docker Hub
echo [Step 1] Pulling latest image from Docker Hub...
docker pull hamzamix/starwise:latest

REM Stop and remove any existing containers
echo [Step 2] Stopping existing containers...
docker-compose down

REM Remove old volumes to start fresh
echo [Step 3] Cleaning up old volumes...
docker volume rm starwise_db 2>nul

REM Start with fresh volume
echo [Step 4] Starting application from Docker Hub...
docker-compose up -d

REM Show logs to verify startup
echo [Step 5] Application status:
docker-compose ps
echo.
echo Application should be accessible at: http://localhost:4000
echo.
echo ============================================
echo    Next Steps:
echo ============================================
echo.
echo 1. Open http://localhost:4000 in your browser
echo 2. Add some test data (repositories, lists, etc.)
echo 3. Once you have test data, come back and run:
echo    build-and-test-migration.bat
echo.
echo This will build the new version with migration system
echo and test if your data is preserved during the upgrade.
echo.

pause