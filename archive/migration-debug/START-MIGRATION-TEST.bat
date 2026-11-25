@echo off
REM StarWise Migration Testing - Start Here
REM This is the main entry point for testing the database migration system

echo ============================================
echo    StarWise Migration Testing
echo ============================================
echo.
echo This script will guide you through the complete migration testing workflow.
echo.
echo BEFORE YOU START:
echo 1. Make sure Docker Desktop is running
echo 2. You should have some test data ready to add
echo 3. You need to be logged into Docker Hub
echo.
echo ============================================
echo    PHASE 1: Deploy Old Version
echo ============================================
echo.
echo Step 1: Run the deployment script
echo    test-migration-workflow.bat
echo.
echo This will:
echo - Pull hamzamix/starwise:latest from Docker Hub
echo - Start with a fresh database
echo - Make the app available at http://localhost:4000
echo.
echo Step 2: Add your test data
echo - Open http://localhost:4000
echo - Add some repositories
echo - Create some lists
echo - Add tags if possible
echo - Verify everything works
echo.
echo ============================================
echo    PHASE 2: Test Migration
echo ============================================
echo.
echo Step 3: Build and test the migration
echo    build-and-test-migration.bat
echo.
echo This will:
echo - Build version 1.1.9test6 with migration system
echo - Start the new version with your existing data
echo - Test if the migration works correctly
echo - Check if all your data is preserved
echo.
echo Step 4: Verify the results
echo - Check the logs for migration status
echo - Visit http://localhost:4000 to verify data
echo - Test basic functionality
echo.
echo ============================================
echo    PHASE 3: Push to Docker Hub (Optional)
echo ============================================
echo.
echo Step 5: If migration worked, push to test
echo    push-test-version.bat
echo.
echo This will:
echo - Push only the :1.1.9test6 tag to Docker Hub
echo - NOT update the :latest tag
echo - Let you test on production safely
echo.
echo ============================================
echo    QUICK START COMMANDS
echo ============================================
echo.
echo 1. Deploy old version:  test-migration-workflow.bat
echo 2. Add test data       (manual step)
echo 3. Test migration:     build-and-test-migration.bat
echo 4. Push test version:  push-test-version.bat
echo.
echo ============================================
echo    ROLLBACK OPTIONS
echo ============================================
echo.
echo If something goes wrong:
echo - rollback-to-latest.bat
echo.
echo ============================================
echo.
echo Ready to start? Press any key to begin with Phase 1...
pause

echo.
echo Starting Phase 1...
call test-migration-workflow.bat