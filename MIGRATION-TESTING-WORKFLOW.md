# StarWise Database Migration Testing Workflow

## Overview

This workflow tests the database migration system from the old JSON-based version to the new version with PostgreSQL migration capabilities.

## Prerequisites

1. Docker Desktop installed and running
2. Docker Hub account (hamzamix)
3. Application data for testing

## Testing Workflow

### Phase 1: Deploy Old Version from Docker Hub

**Step 1: Start with the old version**
```cmd
test-migration-workflow.bat
```

**What this script does:**
1. Pulls `hamzamix/starwise:latest` from Docker Hub
2. Cleans up old containers and volumes
3. Starts the application with a fresh database
4. Application accessible at http://localhost:4000

**Step 2: Add Test Data**
1. Open http://localhost:4000 in your browser
2. Add some repositories using the GitHub integration
3. Create some lists
4. Add some AI tags or user tags
5. Create some backups if possible
6. Verify all data is visible and working

### Phase 2: Build and Test Migration

**Step 3: Build new version and test migration**
```cmd
build-and-test-migration.bat
```

**What this script does:**
1. Stops the current container
2. Creates a backup of the current data
3. Builds a new image tagged as `hamzamix/starwise:1.1.9test6`
4. Starts the new version with the existing data volume
5. Tests if the migration system works correctly
6. Checks logs for migration status

**Step 4: Verify Migration Success**
1. Check the application logs for migration messages
2. Visit http://localhost:4000 to verify your data is preserved
3. Confirm all repositories, lists, tags, and backups are intact
4. Test basic functionality to ensure everything works

### Phase 3: Push Test Version (Optional)

**Step 5: Push to Docker Hub**
```cmd
push-test-version.bat
```

**What this script does:**
1. Logs in to Docker Hub (if not already logged in)
2. Pushes only the `hamzamix/starwise:1.1.9test6` tag
3. Does NOT update the `latest` tag

## Rollback Options

If migration fails or issues arise:

### Rollback to Latest
```cmd
rollback-to-latest.bat
```

### Restore Data Backup
```cmd
docker-compose down
docker volume rm starwise_db
docker volume create starwise_db
docker run --rm -v starwise_db:/data -v "%CD%":/backup alpine tar xzf /backup/data-backup-before-migration.tar.gz -C /data
docker-compose up -d
```

## Expected Results

### Successful Migration Indicators
- ✅ Application starts without errors
- ✅ Migration logs show "Migration successful" or similar
- ✅ All repositories are preserved
- ✅ All lists are preserved
- ✅ All AI tags and user tags are preserved
- ✅ All backup metadata is preserved
- ✅ Application functions normally

### Failed Migration Indicators
- ❌ Application crashes on startup
- ❌ Migration logs show errors
- ❌ Data is missing or corrupted
- ❌ Application shows empty state despite having data

## Test Scenarios

### Minimum Test Data
- 5-10 repositories
- 2-3 lists
- Some repositories in lists
- AI tags on repositories
- User tags on repositories

### Comprehensive Test Data
- 50+ repositories
- 10+ lists
- Multiple repositories in multiple lists
- AI tags on repositories
- User tags on repositories
- Backup metadata for repositories
- Various repository metadata (descriptions, languages, etc.)

## Production Testing

After successful local testing:

1. **Update Production Configuration**
   ```yaml
   # In production docker-compose.yml
   image: hamzamix/starwise:1.1.9test6
   ```

2. **Deploy to Production**
   ```cmd
   docker-compose down
   docker-compose up -d
   ```

3. **Monitor Production Logs**
   ```cmd
   docker-compose logs -f
   ```

4. **Verify Production Data**
   - Check that all production data is preserved
   - Test key functionality
   - Monitor for any issues

## Version Tags

- `hamzamix/starwise:latest` - Current stable version from Docker Hub
- `hamzamix/starwise:1.1.9test6` - Test version with migration system
- `hamzamix/starwise:1.1.9` - Final stable version (after testing)

## Troubleshooting

### Common Issues

1. **Migration fails with database errors**
   - Check backend logs: `docker-compose logs`
   - Verify data backup exists
   - Try restoring from backup

2. **Application won't start**
   - Check port conflicts
   - Verify environment variables
   - Check Docker logs

3. **Data appears missing**
   - Verify volume mount is correct
   - Check data backup
   - Review migration logs

4. **Docker login required**
   ```cmd
   docker login
   ```

### Getting Help

1. Check application logs: `docker-compose logs`
2. Check migration logs in backend logs
3. Review the test data backup
4. Use rollback scripts if needed

## Success Criteria

The migration is considered successful if:
- ✅ All existing data is preserved
- ✅ Application functions normally
- ✅ No data corruption or loss
- ✅ Migration completes without errors
- ✅ Performance is acceptable
- ✅ All features work as expected

## Next Steps After Successful Testing

1. ✅ Tag the version as stable: `hamzamix/starwise:1.1.9`
2. ✅ Update `latest` tag: `docker push hamzamix/starwise:latest`
3. ✅ Update production deployments
4. ✅ Monitor production for 24-48 hours
5. ✅ Document lessons learned
6. ✅ Update deployment procedures