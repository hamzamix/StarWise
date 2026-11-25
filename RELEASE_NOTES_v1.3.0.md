# StarWise v1.3.0 Release Notes

Welcome to StarWise v1.3.0! This release introduces robust improvements to the Unstar History system, advanced Gist synchronization, background processing, and several quality-of-life enhancements for managing your GitHub starred repositories.

## 🚀 Key New Features

### Advanced Unstar History Page
The Unstar History page has been completely redesigned to give you more control and visibility over the repositories you (or the system) have unstarred:
- **Two Distinct Tabs:** History is now clearly split into **"Manual Unstar"** and **"Automatic Unstar"** tabs, making it easy to track what you unstarred intentionally versus what the system cleaned up.
- **Background Update Checker:** The backend now runs a quiet, lightweight background task that routinely checks your unstarred repos for new activity. This prevents GitHub API rate limits while keeping your data fresh.
- **Update Notifications:** A new 🔔 notification badge appears on the History page tabs, alerting you if any unstarred repository has received new updates since it was removed. Clicking it opens a popover where you can quickly **"Star Again"**.
- **Permanent Deletion & Bulk Management:**
  - Added a trash-can icon to single items for individual deletion from your history (with a safety confirmation dialog).
  - Added a bulk-select mode (`DeleteSweepIcon`) specifically to the "Automatic Unstar" tab. You can now **Delete Selected** or securely **Delete All Automatic** to clear out your system-generated history.

### Improved Inactivity Detection (Auto-Cleanup)
- The system's automatic cleanup filter is now strictly tied to **actual code activity** using the repository's `pushed_at` timestamp rather than `updated_at`. This prevents popular but unmaintained repositories from bypassing your inactivity threshold just because someone starred them or opened an issue.

### Enhanced Gist Synchronization
- **Robust Manual Syncing:** Triggers for manual Gist synchronization now force a complete Markdown regeneration, ensuring your Gists are always fully up to date.
- **Fixed Routing Shadows:** Cleaned up duplicate API endpoints in the backend to ensure fast and reliable syncing.

## 🛠 Fixes & Optimizations
- **UI & Experience:**
  - Removed redundant "Imported repositories" descriptions from List headers.
  - Resolved a frontend crash caused by a missing `CloudSyncIcon` import.
  - Implemented application-wide `showConfirm` safety dialogs prior to executing irreversible delete actions in the History tabs.
- **API Optimization (Pagination):**
  - Live GitHub status checks on the History page are now batched (20 items per page) through a completely paginated API system, improving load times drastically.
- **Deployment (Docker):**
  - Completely stripped legacy database migration scripts from the `Dockerfile` to ensure a clean, fast boot directly into the main application.
  - Cleanly bumped the app version to `v1.3.0` across all `package.json`, lockfiles, Docker labels, and the React frontend.
