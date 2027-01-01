import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';

import {
  Button, TextField, Typography, Container, Box, Card, Chip, Select, MenuItem,
  InputLabel, FormControl, FormControlLabel, Switch, CircularProgress, createTheme, ThemeProvider,
  CssBaseline, AppBar, Toolbar, Stack, CardContent, Link, CardActions, Tooltip,
  GlobalStyles, Paper, Pagination, Avatar, List, ListItem, ListItemButton, ListItemText, Divider,
  Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Popover,
  Checkbox, IconButton, InputAdornment, Menu, ListItemIcon, Snackbar, Autocomplete, Grid, alpha,
  Tabs, Tab, ListItemAvatar, Fade, Zoom, Alert, Badge, Drawer, Fab
} from '@mui/material';

import GitHubIcon from '@mui/icons-material/GitHub';
import AddIcon from '@mui/icons-material/Add';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import DehazeIcon from '@mui/icons-material/Dehaze';
import SearchIcon from '@mui/icons-material/Search';
import Brightness4Icon from '@mui/icons-material/Brightness4';
import Brightness7Icon from '@mui/icons-material/Brightness7';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import ForkRightIcon from '@mui/icons-material/ForkRight';
import ClearIcon from '@mui/icons-material/Clear';
import CheckIcon from '@mui/icons-material/Check';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import BackupIcon from '@mui/icons-material/Backup';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import PauseCircleIcon from '@mui/icons-material/PauseCircle';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import HistoryIcon from '@mui/icons-material/History';
import StarIcon from '@mui/icons-material/Star';
import SyncIcon from '@mui/icons-material/Sync';
import BlockIcon from '@mui/icons-material/Block';
import ShareIcon from '@mui/icons-material/Share';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import FileUploadIcon from '@mui/icons-material/FileUpload';
import CollectionsIcon from '@mui/icons-material/Collections';
import FolderIcon from '@mui/icons-material/Folder';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import MergeIcon from '@mui/icons-material/Merge';
import MoveToInboxIcon from '@mui/icons-material/MoveToInbox';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import CloudSyncIcon from '@mui/icons-material/CloudSync';
import CloseIcon from '@mui/icons-material/Close';
import NotificationsIcon from '@mui/icons-material/Notifications';
import ChatIcon from '@mui/icons-material/ChatBubbleOutline';
import SendIcon from '@mui/icons-material/Send';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import BugReportOutlinedIcon from '@mui/icons-material/BugReportOutlined';
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import AnalyticsDashboard from './AnalyticsDashboard';
import ShareModal from './ShareModal';


// Dynamic API URL that adapts to the current host and port
// In development, frontend runs on 5173 but backend (Docker) runs on 4000
const isDevelopment = window.location.port === '5173';
const backendPort = isDevelopment ? '4000' : window.location.port;
const API_BASE_URL = `${window.location.protocol}//${window.location.hostname}:${backendPort}`;
axios.defaults.withCredentials = true;


// --- Helpers ---

const formatTimeAgo = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = new Date();
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  let interval = seconds / 31536000;
  if (interval > 1) return `${Math.floor(interval)} years ago`;
  interval = seconds / 2592000;
  if (interval > 1) return `${Math.floor(interval)} months ago`;
  interval = seconds / 86400;
  if (interval > 1) return `${Math.floor(interval)} days ago`;
  interval = seconds / 3600;
  if (interval > 1) return `${Math.floor(interval)} hours ago`;
  interval = seconds / 60;
  if (interval > 1) return `${Math.floor(interval)} minutes ago`;
  return `${Math.floor(seconds)} seconds ago`;
};

const getLanguageColor = (lang) => {
  if (!lang) return '#ccc';
  let hash = 0;
  for (let i = 0; i < lang.length; i++) {
    hash = lang.charCodeAt(i) + ((hash << 5) - hash);
  }
  let color = '#';
  for (let i = 0; i < 3; i++) {
    const value = (hash >> (i * 8)) & 0xFF;
    color += ('00' + value.toString(16)).substr(-2);
  }
  return color;
};

// --- Theme Definitions ---

const getTheme = (mode) => createTheme({
  palette: {
    mode,
    ...(mode === 'dark'
      ? {
        primary: { main: '#58a6ff' },
        background: { default: '#0d1117', paper: '#161b22' },
        text: { primary: '#c9d1d9', secondary: '#8b949e' },
      }
      : {
        primary: { main: '#1976d2' },
        background: { default: '#f4f6f8', paper: '#ffffff' },
        text: { primary: '#212B36', secondary: '#637381' },
      }),
  },
  typography: {
    fontFamily: '"Roboto", "Helvetica", "Arial", sans-serif',
    h4: { fontWeight: 700 },
    h5: { fontWeight: 600 },
    h6: { fontWeight: 600 },
  },
  components: {
    MuiCard: {
      styleOverrides: {
        root: ({ theme }) => ({
          border: `1px solid ${theme.palette.divider}`,
          backgroundImage: 'none',
        }),
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
        }
      }
    }
  },
});

const GlobalAppStyles = () => (
  <GlobalStyles styles={(theme) => ({
    '*::-webkit-scrollbar': { width: '8px' },
    '*::-webkit-scrollbar-track': { background: theme.palette.background.default },
    '*::-webkit-scrollbar-thumb': { background: theme.palette.divider, borderRadius: '4px' },
    '*::-webkit-scrollbar-thumb:hover': { background: theme.palette.text.secondary },
    '@keyframes pulse': {
      '0%': { opacity: 1 },
      '50%': { opacity: 0.5 },
      '100%': { opacity: 1 }
    },
    '@keyframes spin': {
      '0%': { transform: 'rotate(0deg)' },
      '100%': { transform: 'rotate(360deg)' }
    },
    // Markdown Styles
    '.markdown-body': {
      color: theme.palette.text.primary,
      fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif,"Apple Color Emoji","Segoe UI Emoji"',
      fontSize: '16px',
      lineHeight: 1.5,
      wordWrap: 'break-word',
    },
    '.markdown-body h1, .markdown-body h2': {
      borderBottom: `1px solid ${theme.palette.divider}`,
      paddingBottom: '0.3em',
    },
    '.markdown-body a': {
      color: theme.palette.primary.main,
      textDecoration: 'none',
    },
    '.markdown-body a:hover': {
      textDecoration: 'underline',
    },
    '.markdown-body table': {
      borderSpacing: 0,
      borderCollapse: 'collapse',
      width: '100%',
      marginBottom: '16px',
      display: 'block',
      overflow: 'auto',
    },
    '.markdown-body table th, .markdown-body table td': {
      padding: '6px 13px',
      border: `1px solid ${theme.palette.divider}`,
    },
    '.markdown-body table th': {
      fontWeight: 600,
      backgroundColor: theme.palette.mode === 'dark' ? '#161b22' : '#f6f8fa',
    },
    '.markdown-body table tr': {
      backgroundColor: theme.palette.background.paper,
      borderTop: `1px solid ${theme.palette.divider}`,
    },
    '.markdown-body table tr:nth-of-type(2n)': {
      backgroundColor: theme.palette.mode === 'dark' ? '#0d1117' : '#f6f8fa',
    },
    '.markdown-body img': {
      maxWidth: '100%',
      boxSizing: 'content-box',
      backgroundColor: theme.palette.background.paper, // Fix transparency issues in dark mode
    },
    '.markdown-body blockquote': {
      padding: '0 1em',
      color: theme.palette.text.secondary,
      borderLeft: `0.25em solid ${theme.palette.divider}`,
      marginTop: 0,
      marginBottom: '16px',
    },
    '.markdown-body code': {
      padding: '0.2em 0.4em',
      margin: 0,
      fontSize: '85%',
      backgroundColor: theme.palette.mode === 'dark' ? 'rgba(110,118,129,0.4)' : 'rgba(175,184,193,0.2)',
      borderRadius: '6px',
      fontFamily: 'ui-monospace,SFMono-Regular,SF Mono,Menlo,Consolas,Liberation Mono,monospace',
    },
    '.markdown-body pre': {
      padding: '16px',
      overflow: 'auto',
      fontSize: '85%',
      lineHeight: 1.45,
      backgroundColor: theme.palette.mode === 'dark' ? '#161b22' : '#f6f8fa',
      borderRadius: '6px',
    },
    '.markdown-body pre code': {
      padding: 0,
      margin: 0,
      fontSize: '100%',
      wordBreak: 'normal',
      whiteSpace: 'pre',
      background: 'transparent',
      border: 0,
    }
  })} />
);


// --- Components ---
const cardActionButtonStyle = (theme) => ({
  transition: theme.transitions.create(['box-shadow', 'border-color']),
  '&:hover, &:focus': {
    borderColor: theme.palette.primary.main,
    boxShadow: `0 0 0 3px ${theme.palette.mode === 'dark' ? 'rgba(88, 166, 255, 0.25)' : 'rgba(25, 118, 210, 0.25)'}`,
  },
});

const filterButtonStyle = (theme) => ({
  backgroundColor: theme.palette.mode === 'dark' ? '#21262d' : '#f6f8fa',
  color: 'text.primary',
  border: '1px solid',
  borderColor: theme.palette.mode === 'dark' ? 'rgba(240, 246, 252, 0.1)' : 'rgba(27, 31, 36, 0.15)',
  boxShadow: 'none',
  transition: theme.transitions.create(['border-color', 'box-shadow']),
  '&:hover, &:focus': {
    borderColor: theme.palette.primary.main,
    boxShadow: `0 0 0 3px ${theme.palette.mode === 'dark' ? 'rgba(88, 166, 255, 0.25)' : 'rgba(25, 118, 210, 0.25)'}`,
  },
});

function RepoFilters({ filters, onFiltersChange, languages, lists = [], allTags = [], tagColors = {}, onForceSync, hideLists = false }) {
  const [typeAnchor, setTypeAnchor] = useState(null);
  const [langAnchor, setLangAnchor] = useState(null);
  const [sortAnchor, setSortAnchor] = useState(null);
  const [listAnchor, setListAnchor] = useState(null);
  const [tagAnchor, setTagAnchor] = useState(null);
  const [listSearch, setListSearch] = useState('');
  const [tagSearch, setTagSearch] = useState('');
  const [listTab, setListTab] = useState(0); // 0: My Lists, 1: AI Generated
  const tagSearchRef = useRef(null);

  useEffect(() => {
    if (tagAnchor && tagSearchRef.current) {
      // Small timeout to wait for Menu transition
      setTimeout(() => {
        tagSearchRef.current.focus();
      }, 50);
    }
  }, [tagAnchor]);

  const handleFilterChange = (key, value) => {
    // Close all menus
    setTypeAnchor(null);
    setLangAnchor(null);
    setSortAnchor(null);
    setListAnchor(null);
    setTagAnchor(null);
    setListSearch('');
    setTagSearch('');

    onFiltersChange(prev => ({ ...prev, [key]: value }));
  };

  const handleListToggle = (listId) => {
    const currentListIds = filters.listIds || [];
    const newListIds = currentListIds.includes(listId)
      ? currentListIds.filter(id => id !== listId)
      : [...currentListIds, listId];
    
    onFiltersChange(prev => ({ ...prev, listIds: newListIds }));
  };

  const handleTagToggle = (tag) => {
    const currentTags = filters.tags || [];
    const newTags = currentTags.includes(tag)
      ? currentTags.filter(t => t !== tag)
      : [...currentTags, tag];
    
    onFiltersChange(prev => ({ ...prev, tags: newTags }));
  };

  const sortOptions = {
    'recently-starred': 'Recently starred',
    'recently-active': 'Recently active',
    'stars-desc': 'Most stars',
    'name-asc': 'Name (A-Z)',
    'has-backups': 'Has backups',
  };

  const typeOptions = {
    'all': 'All',
    'public': 'Public',
    'private': 'Private',
    'sources': 'Sources',
    'forks': 'Forks',
    'mirrors': 'Mirrors',
    'templates': 'Templates',
  };

  const activeListCount = (filters.listIds || []).length;
  const activeTagCount = (filters.tags || []).length;

  const filteredLists = useMemo(() => {
    let base = lists;
    if (listTab === 0) base = lists.filter(l => !l.isAIGenerated);
    else base = lists.filter(l => !!l.isAIGenerated);

    if (!listSearch) return base;
    return base.filter(l => l.name.toLowerCase().includes(listSearch.toLowerCase()));
  }, [lists, listSearch, listTab]);

  const filteredTags = useMemo(() => {
    // Hidden until typing: rendering the full tag vocabulary (thousands of
    // MenuItems) dragged down the filter menu and everything behind it.
    if (!tagSearch.trim()) return [];
    const q = tagSearch.toLowerCase();
    return allTags.filter(t => t.toLowerCase().includes(q)).slice(0, 50);
  }, [allTags, tagSearch]);

  return (
    <Stack direction="row" spacing={1} alignItems="center">
      {/* List Filter */}
      {!hideLists && (
        <>
          <Button sx={filterButtonStyle} size="small" endIcon={<ArrowDropDownIcon />} onClick={(e) => setListAnchor(e.currentTarget)}>
            <Typography component="span" sx={{ fontWeight: 400, color: 'text.secondary', mr: 0.5 }}>Lists:</Typography>
            <Typography component="span" sx={{ fontWeight: 600 }}>
              {activeListCount === 0 ? 'All' : `${activeListCount} selected`}
            </Typography>
          </Button>
          <Menu 
            anchorEl={listAnchor} 
            open={Boolean(listAnchor)} 
            onClose={() => { setListAnchor(null); setListSearch(''); }} 
            PaperProps={{ style: { maxHeight: 400, width: 250 } }}
            disableAutoFocusItem
          >
            <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
              <Tabs 
                value={listTab} 
                onChange={(_, v) => setListTab(v)} 
                variant="fullWidth" 
                size="small"
                sx={{ minHeight: 40, '& .MuiTab-root': { py: 1, minHeight: 40, fontSize: '0.7rem', fontWeight: 700 } }}
              >
                <Tab label="My Lists" />
                <Tab label="AI Generated" />
              </Tabs>
            </Box>
            <Box sx={{ p: 1, position: 'sticky', top: 0, backgroundColor: 'background.paper', zIndex: 1 }}>
              <TextField
                fullWidth
                size="small"
                placeholder="Search lists..."
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                autoFocus
                autoComplete="off"
                onKeyDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                sx={{ '& .MuiInputBase-input': { color: 'text.primary' } }}
                InputProps={{
                  startAdornment: <SearchIcon sx={{ color: 'text.secondary', mr: 1, fontSize: 20 }} />,
                }}
              />
            </Box>
            <MenuItem selected={activeListCount === 0 && !listSearch} onClick={() => handleFilterChange('listIds', [])}>
              <ListItemIcon sx={{ minWidth: 32 }}>
                {activeListCount === 0 && <CheckIcon fontSize="small" />}
              </ListItemIcon>
              All Lists
            </MenuItem>
            
            <Divider />
            {filteredLists.length > 0 ? (
              filteredLists.map(list => (
                <MenuItem key={list.id} onClick={() => handleListToggle(list.id)}>
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    {filters.listIds?.includes(list.id) ? <CheckIcon fontSize="small" color="primary" /> : <Box sx={{ width: 20 }} />}
                  </ListItemIcon>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1 }}>
                    {list.color && (
                      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: list.color, flexShrink: 0, border: '1px solid rgba(128,128,128,0.3)' }} />
                    )}
                    <ListItemText primary={list.name} />
                  </Box>
                </MenuItem>
              ))
            ) : (
              <MenuItem disabled>
                <Typography variant="caption" sx={{ px: 2, py: 1, color: 'text.secondary' }}>No matching lists</Typography>
              </MenuItem>
            )}
          </Menu>
        </>
      )}

      {/* Tag Filter */}
      <Button sx={filterButtonStyle} size="small" endIcon={<ArrowDropDownIcon />} onClick={(e) => setTagAnchor(e.currentTarget)}>
        <Typography component="span" sx={{ fontWeight: 400, color: 'text.secondary', mr: 0.5 }}>Tags:</Typography>
        <Typography component="span" sx={{ fontWeight: 600 }}>
          {activeTagCount === 0 ? 'Any' : `${activeTagCount} selected`}
        </Typography>
      </Button>
      <Menu 
        anchorEl={tagAnchor} 
        open={Boolean(tagAnchor)} 
        onClose={() => { setTagAnchor(null); setTagSearch(''); }} 
        PaperProps={{ style: { maxHeight: 500, width: 300 } }}
        disableAutoFocusItem
      >
        <Box sx={{ p: 1, position: 'sticky', top: 0, backgroundColor: 'background.paper', zIndex: 1 }}>
          <TextField
            fullWidth
            size="small"
            placeholder="Search tags..."
            inputRef={tagSearchRef}
            value={tagSearch}
            onChange={(e) => setTagSearch(e.target.value)}
            autoFocus
            autoComplete="off"
            onKeyDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            sx={{ '& .MuiInputBase-input': { color: 'text.primary' } }}
            InputProps={{
              startAdornment: <SearchIcon sx={{ color: 'text.secondary', mr: 1, fontSize: 20 }} />,
            }}
          />
        </Box>
        <MenuItem selected={activeTagCount === 0 && !tagSearch} onClick={() => handleFilterChange('tags', [])}>
          <ListItemIcon sx={{ minWidth: 32 }}>
            {activeTagCount === 0 && <CheckIcon fontSize="small" />}
          </ListItemIcon>
          Any Tags
        </MenuItem>
        <Divider />
        {filteredTags.length > 0 ? (
          <>
            {filteredTags.map(tag => {
              const tagColor = tagColors?.[tag];
              return (
                <MenuItem key={tag} onClick={() => handleTagToggle(tag)}>
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    {filters.tags?.includes(tag) ? <CheckIcon fontSize="small" color="primary" /> : <Box sx={{ width: 20 }} />}
                  </ListItemIcon>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1 }}>
                    {tagColor && (
                      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: tagColor, flexShrink: 0, border: '1px solid rgba(128,128,128,0.3)' }} />
                    )}
                    <ListItemText primary={tag} />
                  </Box>
                </MenuItem>
              );
            })}
            {filteredTags.length === 50 && (
              <MenuItem disabled>
                <Typography variant="caption" sx={{ px: 2, py: 1, color: 'text.secondary' }}>
                  Showing first 50 matches — type more to narrow
                </Typography>
              </MenuItem>
            )}
          </>
        ) : (
          <MenuItem disabled>
            <Typography variant="caption" sx={{ px: 2, py: 1, color: 'text.secondary' }}>
              {tagSearch ? 'No matching tags' : `Type to search ${allTags.length} tags`}
            </Typography>
          </MenuItem>
        )}
      </Menu>

      {/* Logic Toggle (AND/OR) */}
      {(activeListCount > 1 || (filters.tags && filters.tags.length > 1)) && (
        <Tooltip title={`Currently using ${filters.filterLogic === 'and' ? 'AND (must match all)' : 'OR (matches any)'} logic`}>
          <Button
            variant="outlined"
            size="small"
            onClick={() => onFiltersChange(prev => ({ ...prev, filterLogic: prev.filterLogic === 'and' ? 'or' : 'and' }))}
            sx={{
              minWidth: 45,
              height: 30,
              fontSize: '0.7rem',
              fontWeight: 700,
              borderColor: filters.filterLogic === 'and' ? 'primary.main' : 'divider',
              color: filters.filterLogic === 'and' ? 'primary.main' : 'text.secondary'
            }}
          >
            {filters.filterLogic === 'and' ? 'AND' : 'OR'}
          </Button>
        </Tooltip>
      )}

      {/* Type Filter */}
      <Button sx={filterButtonStyle} size="small" endIcon={<ArrowDropDownIcon />} onClick={(e) => setTypeAnchor(e.currentTarget)}>
        <Typography component="span" sx={{ fontWeight: 400, color: 'text.secondary', mr: 0.5 }}>Type:</Typography>
        <Typography component="span" sx={{ fontWeight: 600 }}>{typeOptions[filters.type]}</Typography>
      </Button>
      <Menu anchorEl={typeAnchor} open={Boolean(typeAnchor)} onClose={() => setTypeAnchor(null)}>
        {Object.entries(typeOptions).map(([key, value]) => (
          <MenuItem key={key} selected={filters.type === key} onClick={() => handleFilterChange('type', key)}>
            <ListItemIcon sx={{ minWidth: 32 }}>
              {filters.type === key && <CheckIcon fontSize="small" />}
            </ListItemIcon>
            {value}
          </MenuItem>
        ))}
      </Menu>

      {/* Language Filter */}
      <Button sx={filterButtonStyle} size="small" endIcon={<ArrowDropDownIcon />} onClick={(e) => setLangAnchor(e.currentTarget)}>
        <Typography component="span" sx={{ fontWeight: 400, color: 'text.secondary', mr: 0.5 }}>Language</Typography>
        {filters.language !== 'all' && (
          <Typography component="span" sx={{ fontWeight: 600 }}>: {filters.language}</Typography>
        )}
      </Button>
      <Menu anchorEl={langAnchor} open={Boolean(langAnchor)} onClose={() => setLangAnchor(null)} PaperProps={{ style: { maxHeight: 300 } }}>
        <MenuItem selected={filters.language === 'all'} onClick={() => handleFilterChange('language', 'all')}>All languages</MenuItem>
        {languages.map(lang => (
          <MenuItem key={lang} selected={filters.language === lang} onClick={() => handleFilterChange('language', lang)}>{lang}</MenuItem>
        ))}
      </Menu>

      {/* Sort Filter */}
      <Button sx={filterButtonStyle} size="small" endIcon={<ArrowDropDownIcon />} onClick={(e) => setSortAnchor(e.currentTarget)}>
        <Typography component="span" sx={{ fontWeight: 400, color: 'text.secondary', mr: 0.5 }}>Sort by:</Typography>
        <Typography component="span" sx={{ fontWeight: 600 }}>{sortOptions[filters.sort]}</Typography>
      </Button>
      <Menu anchorEl={sortAnchor} open={Boolean(sortAnchor)} onClose={() => setSortAnchor(null)}>
        {Object.entries(sortOptions).map(([key, value]) => (
          <MenuItem key={key} selected={filters.sort === key} onClick={() => handleFilterChange('sort', key)}>{value}</MenuItem>
        ))}
      </Menu>

      {/* Clear Filters */}
      {(filters.type !== 'all' || filters.language !== 'all' || activeListCount > 0 || activeTagCount > 0) && (
        <Tooltip title="Clear all filters">
          <IconButton 
            size="small" 
            onClick={() => onFiltersChange({ 
              type: 'all', 
              language: 'all', 
              sort: 'recently-starred',
              listIds: [],
              tags: [],
              filterLogic: 'or'
            })}
            sx={{ ml: 1, color: 'text.secondary', '&:hover': { color: 'error.main' } }}
          >
            <ClearIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  );
}


function ListManagementPopover({ repo, lists, open, anchorEl, onClose, onMoveRepo, onCreateList }) {
  const [search, setSearch] = useState('');
  const [newListName, setNewListName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [tab, setTab] = useState(0); // 0: My Lists, 1: AI Generated

  const filteredLists = useMemo(() => {
    let base = lists;
    if (tab === 0) base = lists.filter(l => !l.isAIGenerated);
    else base = lists.filter(l => !!l.isAIGenerated);

    return base.filter(l => l.name.toLowerCase().includes(search.toLowerCase()));
  }, [lists, search, tab]);

  const handleToggleList = (listId) => {
    onMoveRepo(repo.id, listId);
  };

  const handleCreateAndAdd = async () => {
    if (!newListName.trim() || isCreating) return;
    setIsCreating(true);
    try {
      const newList = await onCreateList(newListName.trim());
      if (newList && newList.id) {
        onMoveRepo(repo.id, newList.id);
        setNewListName('');
      }
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
    >
      <Paper sx={{ width: 310, p: 0, overflow: 'hidden', borderRadius: '16px' }}>
        {/* Header */}
        <Box sx={{ px: 2.5, pt: 2, pb: 1.5, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'action.hover' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 800, letterSpacing: '-0.01em' }}>Add to list...</Typography>
          <Typography variant="caption" color="text.secondary">Select one or more lists for this repository</Typography>
        </Box>

        <Box sx={{ px: 2, pt: 1.5 }}>
          <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 1.5 }}>
            <Tabs 
              value={tab} 
              onChange={(_, v) => setTab(v)} 
              variant="fullWidth" 
              sx={{ minHeight: 32, '& .MuiTab-root': { py: 0.5, minHeight: 32, fontSize: '0.7rem', fontWeight: 700 } }}
            >
              <Tab label="My Lists" />
              <Tab label="AI Generated" />
            </Tabs>
          </Box>

          <TextField
            fullWidth
            size="small"
            placeholder="Search lists..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: search && (
                <InputAdornment position="end">
                  <IconButton aria-label="clear search" onClick={() => setSearch('')} edge="end" size="small">
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ),
              sx: { borderRadius: '10px' }
            }}
            sx={{ mb: 1 }}
          />
        </Box>

        <Box sx={{ maxHeight: 240, overflowY: 'auto', px: 1 }}>
          <List dense disablePadding>
            {filteredLists.map(list => {
              const isInList = repo.listIds && repo.listIds.includes(list.id);
              return (
                <ListItem key={list.id} disablePadding sx={{ mb: 0.5 }}>
                  <ListItemButton
                    onClick={() => handleToggleList(list.id)}
                    sx={{
                      borderRadius: '10px',
                      py: 0.75,
                      transition: 'all 0.15s ease',
                      bgcolor: isInList ? (theme) => alpha(list.color || theme.palette.primary.main, 0.08) : 'transparent',
                      border: '1px solid',
                      borderColor: isInList ? (list.color || 'primary.main') : 'transparent',
                      '&:hover': {
                        bgcolor: (theme) => alpha(list.color || theme.palette.primary.main, 0.12),
                        borderColor: list.color || 'primary.main',
                      }
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: 30 }}>
                      <Checkbox
                        edge="start"
                        checked={isInList}
                        tabIndex={-1}
                        disableRipple
                        size="small"
                        sx={{
                          p: 0,
                          color: list.color || 'primary.main',
                          '&.Mui-checked': { color: list.color || 'primary.main' }
                        }}
                      />
                    </ListItemIcon>
                    {list.color && (
                      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: list.color, flexShrink: 0, mr: 1, border: '1px solid rgba(128,128,128,0.3)' }} />
                    )}
                    <ListItemText 
                      primary={list.name} 
                      primaryTypographyProps={{ 
                        variant: 'body2', 
                        fontWeight: isInList ? 700 : 400,
                        color: isInList ? (list.color || 'primary.main') : 'text.primary'
                      }} 
                    />
                    {isInList && (
                      <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: list.color || 'primary.main', ml: 0.5 }} />
                    )}
                  </ListItemButton>
                </ListItem>
              );
            })}
            {filteredLists.length === 0 && (
              <Box sx={{ py: 4, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  {lists.length === 0 ? "No lists yet. Create one below." : "No matching lists in this tab."}
                </Typography>
              </Box>
            )}
          </List>
        </Box>

        <Box sx={{ px: 2, pb: 2, pt: 1, borderTop: '1px solid', borderColor: 'divider', mt: 0.5 }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1, fontWeight: 600 }}>CREATE NEW LIST</Typography>
          <Stack direction="row" spacing={1}>
            <TextField
              fullWidth
              size="small"
              placeholder="New list name..."
              value={newListName}
              onChange={e => setNewListName(e.target.value)}
              onKeyPress={e => e.key === 'Enter' && handleCreateAndAdd()}
              disabled={isCreating}
              InputProps={{ sx: { borderRadius: '10px' } }}
            />
            <IconButton 
              onClick={handleCreateAndAdd} 
              size="small" 
              disabled={isCreating || !newListName.trim()}
              color="primary"
              sx={{ border: '1px solid', borderColor: 'primary.main', borderRadius: '10px', px: 1.5 }}
            >
              {isCreating ? <CircularProgress size={16} /> : <AddIcon />}
            </IconButton>
          </Stack>
        </Box>
      </Paper>
    </Popover>
  );
}

const PreBlock = ({ children, node, ...props }) => {
  const [copied, setCopied] = useState(false);
  const preRef = useRef(null);

  const handleCopy = () => {
    if (preRef.current) {
      const text = preRef.current.innerText;
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Box sx={{ position: 'relative', mb: 2, '&:hover .copy-button': { opacity: 1 } }}>
      <Box
        component="pre"
        ref={preRef}
        sx={{
          m: 0,
          p: 2,
          borderRadius: 1,
          backgroundColor: (theme) => theme.palette.mode === 'dark' ? '#161b22' : '#f6f8fa',
          overflow: 'auto',
          border: 1,
          borderColor: 'divider',
          fontSize: '0.875rem',
          fontFamily: 'monospace',
          '& code': {
            backgroundColor: 'transparent !important',
            p: 0,
            border: 'none',
          }
        }}
        {...props}
      >
        {children}
      </Box>
      <IconButton
        className="copy-button"
        onClick={handleCopy}
        size="small"
        sx={{
          position: 'absolute',
          top: 8,
          right: 8,
          opacity: 0,
          transition: 'opacity 0.2s',
          color: 'text.secondary',
          backgroundColor: 'background.paper',
          border: '1px solid',
          borderColor: 'divider',
          '&:hover': {
            backgroundColor: 'action.hover',
            borderColor: 'text.primary',
          }
        }}
        title="Copy code"
      >
        {copied ? <CheckIcon fontSize="small" color="success" /> : <ContentCopyIcon fontSize="small" />}
      </IconButton>
    </Box>
  );
};

function ReadmeViewer({ open, onClose, repo }) {
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open && repo) {
      setLoading(true);
      setError(null);
      axios.get(`${API_BASE_URL}/api/repos/${repo.id}/readme`)
        .then(res => setContent(res.data))
        .catch(err => {
          console.error("Failed to fetch readme", err);
          setError("Failed to load README. It might be missing or empty.");
        })
        .finally(() => setLoading(false));
    } else {
      setContent('');
    }
  }, [open, repo]);

  const ImageRenderer = ({ node, ...props }) => {
    let src = props.src;
    if (src && !src.startsWith('http') && !src.startsWith('data:')) {
      const branch = repo.default_branch || 'main';
      const cleanPath = src.replace(/^\.?\//, '');
      src = `https://raw.githubusercontent.com/${repo.full_name}/${branch}/${cleanPath}`;
    }
    return <img {...props} src={src} style={{ maxWidth: '100%' }} />;
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth scroll="paper">
      <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <MenuBookIcon />
          {repo?.full_name} - README
        </Box>
        <IconButton onClick={onClose} size="small"><ClearIcon /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
            <CircularProgress />
          </Box>
        ) : error ? (
          <Typography color="error" align="center" sx={{ p: 4 }}>{error}</Typography>
        ) : (
          <Box className="markdown-body" sx={{ '& img': { maxWidth: '100%' }, '& pre': { overflow: 'auto' } }}>
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeRaw]}
              components={{
                pre: PreBlock,
                img: ImageRenderer
              }}
            >
              {content}
            </ReactMarkdown>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button
          variant="contained"
          startIcon={<GitHubIcon />}
          href={repo?.html_url}
          target="_blank"
        >
          View on GitHub
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function AppDialog({ open, title, message, type, onConfirm, onCancel, accentColor }) {
  return (
    <Dialog 
      open={open} 
      onClose={onCancel}
      PaperProps={{
        sx: {
          borderRadius: 2,
          backgroundImage: 'none',
          bgcolor: 'background.paper',
          minWidth: 320
        }
      }}
    >
      <DialogTitle sx={{ fontWeight: 600, color: type === 'error' ? 'error.main' : 'text.primary' }}>
        {title || (type === 'confirm' ? 'Confirm Action' : 'Notification')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ color: 'text.secondary' }}>
          {message}
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ p: 2, pt: 0 }}>
        {type === 'confirm' ? (
          <>
            <Button onClick={onCancel} color="inherit">Cancel</Button>
            <Button 
              onClick={onConfirm} 
              variant="contained" 
              autoFocus 
              sx={{ bgcolor: accentColor, '&:hover': { opacity: 0.9, bgcolor: accentColor } }}
            >
              Confirm
            </Button>
          </>
        ) : (
          <Button 
            onClick={onCancel} 
            variant="contained" 
            autoFocus
            sx={{ bgcolor: accentColor, '&:hover': { opacity: 0.9, bgcolor: accentColor } }}
          >
            OK
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

interface RepoCardProps {
  key?: any;
  repo: any;
  lists: any[];
  onMoveRepo: (repoId: any, listId: any) => Promise<void>;
  onAddTag: (repoId: any, tag: any) => Promise<void>;
  onDeleteTag: (repoId: any, tag: any) => Promise<void>;
  onSuggestTags: (repoId: any) => Promise<void>;
  onCreateList: (listName: any) => Promise<any>;
  onTagClick: (tag: any) => void;
  onUpdateRepo?: (updatedRepo: any) => void;
  onUnstar: (repoId: any) => Promise<void>;
  onListClick: (listId: any) => void;
  tagColors?: any;
  showMessage?: (message: string, title?: string, type?: string) => void;
  showConfirm?: (message: string, onConfirm: () => void, title?: string) => void;
}

const RepoCard = React.memo(function RepoCard({ repo, lists, onMoveRepo, onAddTag, onDeleteTag, onSuggestTags, onCreateList, onTagClick, onUpdateRepo, onUnstar, onListClick, tagColors, showMessage, showConfirm }: RepoCardProps) {
  const [newTag, setNewTag] = useState('');
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [readmeOpen, setReadmeOpen] = useState(false); // State for ReadmeViewer
  const [listMenuAnchor, setListMenuAnchor] = useState(null);
  const [latestRelease, setLatestRelease] = useState(repo.latestReleaseTag);
  const [isFetchingRelease, setIsFetchingRelease] = useState(false);
  const [backupMenuAnchor, setBackupMenuAnchor] = useState(null);
  const [disableConfirmOpen, setDisableConfirmOpen] = useState(false);

  useEffect(() => {
    if (repo.latestReleaseTag === undefined && !isFetchingRelease) {
      setIsFetchingRelease(true);
      axios.get(`${API_BASE_URL}/api/repos/${repo.id}/latest-release`)
        .then(response => {
          const tag = response.data.latestReleaseTag;
          setLatestRelease(tag);
          if (onUpdateRepo) {
            onUpdateRepo({ ...repo, latestReleaseTag: tag });
          }
        })
        .catch(error => {
          console.log(`Could not fetch release for ${repo.full_name}`, error);
          if (onUpdateRepo) {
            onUpdateRepo({ ...repo, latestReleaseTag: null }); // Cache null to prevent refetch
          }
        })
        .finally(() => {
          setIsFetchingRelease(false);
        });
    }
  }, [repo, onUpdateRepo, isFetchingRelease]);

  const handleAddTag = () => {
    if (newTag.trim()) {
      onAddTag(repo.id, newTag.trim());
      setNewTag('');
    }
  };

  const handleSuggestTags = async () => {
    setIsSuggesting(true);
    try {
      await onSuggestTags(repo.id);
    } catch (e) {
      // Parent component will show an alert
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleUnstar = () => {
    showConfirm(`Are you sure you want to unstar ${repo.full_name}?`, () => {
      onUnstar(repo.id);
    });
  };

  const handleBackup = async (event) => {
    // If backup exists, show menu
    if (repo.backup && repo.backup.status === 'success' && event) {
      setBackupMenuAnchor(event.currentTarget);
      return;
    }

    setIsBackingUp(true);
    try {
      const response = await axios.post(`${API_BASE_URL}/api/repos/${repo.id}/backup`);
      if (response.data.success && onUpdateRepo) {
        onUpdateRepo({ ...repo, backup: response.data.backup });
      }
    } catch (error) {
      console.error('Backup failed:', error);
      showMessage('Failed to create backup', 'Error', 'error');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleDisableBackup = async (deleteFiles) => {
    try {
      // Use resetRecord=true to remove it from the list if deleting files or if user wants to 'forget'
      // deleteFiles=true -> delete everything
      // deleteFiles=false -> reset record (forget) but keep files
      await axios.delete(`${API_BASE_URL}/api/repos/${repo.id}/backup?resetRecord=true&deleteFiles=${deleteFiles}`);
      setDisableConfirmOpen(false);
      setBackupMenuAnchor(null);
      if (onUpdateRepo) {
        // Update local state to reflect disabled status
        onUpdateRepo({
          ...repo,
          backup: {
            ...repo.backup,
            status: 'none', // Removed from UI perspective
            scheduledUpdates: false
          }
        });
      }
    } catch (error) {
      console.error('Error disabling backup:', error);
      showMessage('Failed to delete backup', 'Error', 'error');
    }
  };

  const getBackupButtonColor = () => {
    if (!repo.backup || repo.backup.status === 'none' || !repo.backup.status) return 'inherit';
    // Check if backup is disabled (has backup but scheduledUpdates is false)
    if (repo.backup.status === 'success' && repo.backup.scheduledUpdates === false) return 'warning';
    switch (repo.backup.status) {
      case 'success': return 'success';
      case 'error': return 'error';
      case 'in_progress': return 'primary';
      default: return 'inherit';
    }
  };

  const getBackupButtonIcon = () => {
    if (isBackingUp) return <CircularProgress size={16} color="inherit" />;
    if (!repo.backup || repo.backup.status === 'none' || !repo.backup.status) return <BackupIcon />;
    // Check if backup is disabled
    if (repo.backup.status === 'success' && repo.backup.scheduledUpdates === false) return <PauseCircleIcon />;
    switch (repo.backup.status) {
      case 'success': return <CheckCircleIcon />;
      case 'error': return <ErrorIcon />;
      case 'in_progress': return <CircularProgress size={16} color="inherit" />;
      default: return <BackupIcon />;
    }
  };

  const handleTagClick = (tag) => {
    if (onTagClick) {
      onTagClick(tag);
    }
  };

  return (
    <>
      <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <Avatar src={repo.owner.avatar_url} alt={repo.owner.login} sx={{ width: 32, height: 32, fontSize: 14, flexShrink: 0, mt: 0.25 }} />
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography variant="subtitle1" component="div" fontWeight={700} sx={{ lineHeight: 1.3 }}>
                <Tooltip title={repo.full_name}>
                  <Link href={repo.html_url} target="_blank" rel="noopener noreferrer" color="inherit" underline="hover" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {(repo.full_name || '').split('/').pop()}
                  </Link>
                </Tooltip>
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ mt: 0.25, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', fontSize: '0.78rem' }}>
                {repo.description}
              </Typography>
            </Box>
            <Box sx={{ flexShrink: 0, mt: 0.25, minHeight: 20 }}>
              {latestRelease && (
                <Tooltip title="Latest Release">
                  <Chip
                    size="small"
                    label={latestRelease}
                    variant="outlined"
                    sx={{ height: 20, fontSize: '0.68rem', fontWeight: 600, maxWidth: 110 }}
                  />
                </Tooltip>
              )}
              {isFetchingRelease && !latestRelease && <CircularProgress size={12} sx={{ display: 'block' }} />}
            </Box>
          </Stack>

          <Stack direction="row" alignItems="center" sx={{ flexWrap: 'wrap', gap: 1, mt: 1.5, color: 'text.secondary', fontSize: '0.8rem' }}>
            {repo.language && (
              <Stack direction="row" alignItems="center" spacing={0.5}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: getLanguageColor(repo.language) }} />
                <Typography variant="body2" component="span">{repo.language}</Typography>
              </Stack>
            )}
            <Stack direction="row" alignItems="center" spacing={0.5}>
              <StarBorderIcon sx={{ fontSize: '1rem' }} />
              <Typography variant="body2" component="span">{repo.stargazers_count.toLocaleString()}</Typography>
            </Stack>
            {repo.updated_at && (
              <Tooltip title={new Date(repo.updated_at).toLocaleString()}>
                <Typography variant="body2" component="span">
                  Updated {formatTimeAgo(repo.updated_at)}
                </Typography>
              </Tooltip>
            )}
            <Stack direction="row" alignItems="center" spacing={0.5}>
              <ForkRightIcon sx={{ fontSize: '1rem' }} />
              <Typography variant="body2" component="span">{repo.forks_count.toLocaleString()}</Typography>
            </Stack>
          </Stack>

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1.5 }}>
            {/* List Badges */}
            {repo.listIds && repo.listIds.length > 0 && (
              <>
                {repo.listIds.slice(0, 2).map(listId => {
                  const list = lists.find(l => l.id === listId);
                  if (!list) return null;
                  return (
                    <Chip
                      key={`list-${list.id}`}
                      label={list.name}
                      size="small"
                      variant="filled"
                      onClick={(e) => { e.stopPropagation(); onListClick(list.id); }}
                      sx={(theme) => ({ 
                        fontWeight: 700, 
                        fontSize: '0.7rem', 
                        cursor: 'pointer', 
                        textTransform: 'uppercase',
                        letterSpacing: '0.02em',
                        bgcolor: list.color ? alpha(list.color, 0.15) : alpha(theme.palette.primary.main, 0.15),
                        color: list.color || theme.palette.primary.main,
                        border: `1px solid ${list.color || theme.palette.primary.main}`,
                        backdropFilter: 'blur(8px)',
                        boxShadow: `0 0 10px ${alpha(list.color || theme.palette.primary.main, 0.2)}`,
                        transition: 'all 0.3s ease',
                        '&:hover': { 
                          bgcolor: list.color ? alpha(list.color, 0.25) : alpha(theme.palette.primary.main, 0.25),
                          boxShadow: `0 0 15px ${alpha(list.color || theme.palette.primary.main, 0.4)}`,
                          transform: 'translateY(-1px)'
                        } 
                      })}
                    />
                  );
                })}
                {repo.listIds.length > 2 && (
                  <Tooltip title={repo.listIds.slice(2).map(id => lists.find(l => l.id === id)?.name).join(', ')}>
                      <Chip
                        label={`+${repo.listIds.length - 2} more`}
                        size="small"
                        variant="outlined"
                        sx={(theme) => ({ 
                          fontWeight: 700, 
                          fontSize: '0.7rem',
                          textTransform: 'uppercase',
                          borderColor: theme.palette.primary.main,
                          color: theme.palette.primary.main,
                          bgcolor: alpha(theme.palette.primary.main, 0.05),
                          '&:hover': {
                            bgcolor: alpha(theme.palette.primary.main, 0.1)
                          }
                        })}
                      />
                  </Tooltip>
                )}
              </>
            )}

            {repo.aiTags && repo.aiTags.map(tag => (
              <Chip
                key={`ai-${tag}`}
                label={tag}
                size="small"
                onClick={(e) => { e.stopPropagation(); onTagClick(tag); }}
                sx={{ 
                  fontSize: '0.75rem', 
                  cursor: 'pointer',
                  bgcolor: tagColors?.[tag] || 'action.hover',
                  color: tagColors?.[tag] ? '#000' : 'text.primary',
                  '&:hover': { opacity: 0.8, bgcolor: tagColors?.[tag] || 'action.selected' }
                }}
              />
            ))}
            {repo.userTags && repo.userTags.map(tag => (
              <Chip
                key={`user-${tag}`}
                label={tag}
                size="small"
                variant="outlined"
                onClick={(e) => { e.stopPropagation(); onTagClick(tag); }}
                onDelete={(e) => { e.stopPropagation(); onDeleteTag(repo.id, tag); }}
                sx={{ 
                  fontSize: '0.75rem', 
                  cursor: 'pointer',
                  borderColor: tagColors?.[tag] || 'primary.main',
                  color: tagColors?.[tag] ? '#000' : 'primary.main',
                  '& .MuiChip-deleteIcon': { color: tagColors?.[tag] || 'primary.main' }
                }}
              />
            ))}
          </Box>

          <Box sx={{ flexGrow: 1 }} />

          <Box sx={{ mt: 2 }}>
            <TextField
              placeholder="Add tag + Enter"
              size="small"
              variant="outlined"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleAddTag()}
              fullWidth
              sx={{ '& .MuiOutlinedInput-input': { py: 0.25, fontSize: '0.8rem' } }}
            />
          </Box>
        </CardContent>
        <CardActions sx={{ px: 1.5, py: 1, justifyContent: 'space-between', backgroundColor: 'action.hover' }}>
          <Stack direction="row" spacing={1}>
            <Tooltip title="UNSTAR REPOSITORY">
              <IconButton
                onClick={handleUnstar}
                color="error"
                size="small"
              >
                <StarBorderIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="SUGGEST TAGS WITH AI">
              <span>
                <IconButton
                  onClick={handleSuggestTags}
                  disabled={isSuggesting}
                  size="small"
                >
                  {isSuggesting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
          <Stack direction="row" spacing={1} alignItems="center">
            <Tooltip title="READ README">
              <IconButton
                onClick={() => setReadmeOpen(true)}
                size="small"
              >
                <MenuBookIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="MANAGE LISTS">
              <IconButton
                onClick={(e) => setListMenuAnchor(e.currentTarget)}
                size="small"
              >
                <DehazeIcon />
              </IconButton>
            </Tooltip>
            <Tooltip
              title={
                isBackingUp ? 'Backup in progress...' :
                  !repo.backup || repo.backup.status === 'none' || !repo.backup.status ? 'Click to backup this repository' :
                    repo.backup.status === 'success' && repo.backup.scheduledUpdates === false ? `Backup exists but auto-backups disabled${repo.backup.versions?.length > 1 ? ` (${repo.backup.versions.length} versions)` : ''}` :
                      repo.backup.status === 'success' ? `Backed up ${repo.backup.lastBackup ? formatTimeAgo(repo.backup.lastBackup) : 'recently'}${repo.backup.versions?.length > 1 ? ` (${repo.backup.versions.length} versions)` : ''}` :
                        repo.backup.status === 'error' ? 'Backup failed - click to retry' :
                          repo.backup.status === 'in_progress' ? 'Backup in progress...' :
                            'Click to backup this repository'
              }
            >
              <IconButton
                color={getBackupButtonColor()}
                onClick={handleBackup}
                disabled={isBackingUp}
                size="small"
              >
                {getBackupButtonIcon()}
              </IconButton>
            </Tooltip>
          </Stack>
        </CardActions>
      </Card>
      <ListManagementPopover
        repo={repo}
        lists={lists}
        open={Boolean(listMenuAnchor)}
        anchorEl={listMenuAnchor}
        onClose={() => setListMenuAnchor(null)}
        onMoveRepo={(repoId, listId) => {
          onMoveRepo(repoId, listId);
          // Don't close popover, allows for multiple changes
        }}
        onCreateList={onCreateList}
      />
      <Menu
        anchorEl={backupMenuAnchor}
        open={Boolean(backupMenuAnchor)}
        onClose={() => setBackupMenuAnchor(null)}
      >
        {repo.backup?.scheduledUpdates === false && (
          <MenuItem onClick={async () => {
            setBackupMenuAnchor(null);
            try {
              await axios.post(`${API_BASE_URL}/api/repos/${repo.id}/backup/enable-auto-updates`);
              if (onUpdateRepo) {
                onUpdateRepo({
                  ...repo,
                  backup: {
                    ...repo.backup,
                    scheduledUpdates: true
                  }
                });
              }
            } catch (error) {
              console.error('Error enabling auto-updates:', error);
              alert('Failed to enable auto-updates');
            }
          }}>
            Enable Auto-Backups
          </MenuItem>
        )}
        {repo.backup?.scheduledUpdates !== false && (
          <MenuItem onClick={() => {
            setBackupMenuAnchor(null);
            setDisableConfirmOpen(true);
          }}>
            Disable Backup
          </MenuItem>
        )}
      </Menu>

      <Dialog open={disableConfirmOpen} onClose={() => setDisableConfirmOpen(false)}>
        <DialogTitle>Delete Backup?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Do you want to delete the backup for "{repo.full_name}"?
            <br /><br />
            You can remove the repository from this list but keep the files on your disk, or delete everything.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDisableConfirmOpen(false)}>Cancel</Button>
          <Button onClick={() => handleDisableBackup(false)} color="inherit">
            Remove & Keep Files
          </Button>
          <Button onClick={() => handleDisableBackup(true)} color="error" variant="contained" autoFocus>
            Delete Everything
          </Button>
        </DialogActions>
      </Dialog>
      <ReadmeViewer
        open={readmeOpen}
        onClose={() => setReadmeOpen(false)}
        repo={repo}
      />
    </>
  );
});

// --- Pages ---

// Discover: trending GitHub repos + AI-curated picks based on the collection
function DiscoverPage({ showMessage, onRepoAdded }) {
  const [data, setData] = useState({ trending: [], foryou: [], profile: null });
  const [fetchedAt, setFetchedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [language, setLanguage] = useState('');
  const [topic, setTopic] = useState('');
  const [hidden, setHidden] = useState(new Set()); // locally hidden this session
  const [starred, setStarred] = useState(new Set()); // starred from Discover

  const load = async (refresh = false) => {
    refresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const res = refresh
        ? await axios.post(`${API_BASE_URL}/api/discover/refresh`)
        : await axios.get(`${API_BASE_URL}/api/discover`);
      setData({
        trending: res.data.trending || [],
        foryou: res.data.foryou || [],
        profile: res.data.profile || null
      });
      setFetchedAt(res.data.fetchedAt || null);
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to load discoveries');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Filter chips narrow the results client-side
  const passes = (c) =>
    (!language || c.language === language) &&
    (!topic || (c.topics || []).some(t => t.toLowerCase() === topic.toLowerCase())) &&
    !hidden.has(c.full_name);

  const languages = useMemo(() => {
    const counts = {};
    for (const c of [...data.trending, ...data.foryou]) {
      if (c.language) counts[c.language] = (counts[c.language] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
  }, [data.trending, data.foryou]);

  const topics = useMemo(() => {
    const counts = {};
    for (const c of [...data.trending, ...data.foryou]) {
      for (const t of c.topics || []) counts[t] = (counts[t] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
  }, [data.trending, data.foryou]);

  const starRepo = async (c) => {
    try {
      await axios.post(`${API_BASE_URL}/api/discover/star`, { candidate: c });
      setStarred(prev => new Set(prev).add(c.full_name));
      showMessage?.(`Starred ${c.full_name} - it now appears in your collection`, 'Starred', 'success');
      onRepoAdded?.();
    } catch (e) {
      showMessage?.(e.response?.data?.error || 'Failed to star repository', 'Error', 'error');
    }
  };

  const hideRepo = async (c) => {
    setHidden(prev => new Set(prev).add(c.full_name));
    try {
      await axios.post(`${API_BASE_URL}/api/discover/feedback`, { full_name: c.full_name, action: 'hide' });
      showMessage?.(`Hidden ${c.full_name} from discovery`, 'Hidden', 'info');
    } catch (e) {
      showMessage?.('Failed to save preference', 'Error', 'error');
    }
  };

  const DiscoverCard = ({ c }) => (
    <Card variant="outlined" sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardContent sx={{ flex: 1, pb: 1 }}>
        <Link href={c.html_url} target="_blank" rel="noopener" variant="subtitle2" underline="hover">
          {c.full_name}
        </Link>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          {c.description || 'No description'}
        </Typography>
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
          {c.language && <Chip size="small" label={c.language} sx={{ height: 20, fontSize: '0.65rem' }} />}
          <Chip size="small" label={`★ ${c.stargazers_count}`} sx={{ height: 20, fontSize: '0.65rem' }} />
          {(c.topics || []).slice(0, 3).map(t => (
            <Chip key={t} size="small" label={t} variant="outlined" sx={{ height: 20, fontSize: '0.65rem' }} />
          ))}
        </Stack>
        {c.reason && (
          <Typography variant="caption" sx={{ display: 'block', fontStyle: 'italic', color: 'text.secondary' }}>
            💡 {c.reason}
          </Typography>
        )}
      </CardContent>
      <CardActions sx={{ pt: 0, justifyContent: 'space-between' }}>
        <Button
          size="small"
          variant={starred.has(c.full_name) ? 'outlined' : 'contained'}
          startIcon={starred.has(c.full_name) ? <StarIcon /> : <StarBorderIcon />}
          disabled={starred.has(c.full_name)}
          onClick={() => starRepo(c)}
        >
          {starred.has(c.full_name) ? 'Starred' : 'Star'}
        </Button>
        <Button size="small" color="inherit" startIcon={<ClearIcon />} onClick={() => hideRepo(c)}>
          Not interested
        </Button>
      </CardActions>
    </Card>
  );

  const Section = ({ title, items, icon }) => (
    <Box sx={{ mb: 4 }}>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
        {icon}
        <Typography variant="h6">{title}</Typography>
        <Typography variant="caption" color="text.secondary">({items.length})</Typography>
      </Stack>
      {items.length === 0 ? (
        <Typography variant="body2" color="text.secondary">Nothing to show right now.</Typography>
      ) : (
        <Grid container spacing={2}>
          {items.map(c => (
            <Grid item xs={12} sm={6} md={4} key={c.id}>
              <DiscoverCard c={c} />
            </Grid>
          ))}
        </Grid>
      )}
    </Box>
  );

  return (
    <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
        <Typography variant="h5">Discover</Typography>
        <Button
          variant="outlined"
          startIcon={<SyncIcon />}
          disabled={refreshing}
          onClick={() => load(true)}
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </Button>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
        Trending and recommended repositories based on your collection
        {fetchedAt ? ` · updated ${new Date(fetchedAt).toLocaleString()}` : ''}
      </Typography>

      {(languages.length > 0 || topics.length > 0) && (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 3 }}>
          {languages.map(l => (
            <Chip
              key={`l-${l}`}
              label={l}
              size="small"
              color={language === l ? 'primary' : 'default'}
              variant={language === l ? 'filled' : 'outlined'}
              onClick={() => setLanguage(language === l ? '' : l)}
            />
          ))}
          {topics.map(t => (
            <Chip
              key={`t-${t}`}
              label={`#${t}`}
              size="small"
              color={topic === t ? 'primary' : 'default'}
              variant={topic === t ? 'filled' : 'outlined'}
              onClick={() => setTopic(topic === t ? '' : t)}
            />
          ))}
        </Stack>
      )}

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><CircularProgress /></Box>
      ) : error ? (
        <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => load(true)}>Retry</Button>}>
          {error}
        </Alert>
      ) : (
        <>
          <Section title="Picked for you" items={data.foryou.filter(passes)} icon={<AutoAwesomeIcon color="primary" />} />
          <Section title="Trending now" items={data.trending.filter(passes)} icon={<StarIcon color="primary" />} />
        </>
      )}
    </Container>
  );
}

function HomePage({ dataVersion, onForceSync, onSuggestSyncActiveChange, tagColors, showMessage, showConfirm }) {
  const [repos, setRepos] = useState([]);
  const [lists, setLists] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Initialize filters from localStorage or default
  const [filters, setFilters] = useState(() => {
    const defaultFilters = { 
      type: 'all', 
      language: 'all', 
      sort: 'recently-starred',
      listIds: [],
      tags: [],
      filterLogic: 'or'
    };
    try {
      const saved = localStorage.getItem('starwise-filters');
      if (saved) {
        const parsed = JSON.parse(saved);
        // Merge with defaults to ensure new fields exist
        return { ...defaultFilters, ...parsed };
      }
      return defaultFilters;
    } catch {
      return defaultFilters;
    }
  });

  const [languages, setLanguages] = useState([]);
  const [allTags, setAllTags] = useState([]);
  const filtersRef = useRef(filters);

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);


  // Update filtersRef and save to localStorage whenever filters change
  useEffect(() => {
    filtersRef.current = filters;
    localStorage.setItem('starwise-filters', JSON.stringify(filters));
  }, [filters]);

  useEffect(() => {
    const fetchLanguages = async () => {
      try {
        const [langRes, tagRes] = await Promise.all([
          axios.get(`${API_BASE_URL}/api/languages`),
          axios.get(`${API_BASE_URL}/api/tags`)
        ]);
        setLanguages(langRes.data);
        setAllTags(tagRes.data);
      } catch (e) {
        console.error("Failed to fetch languages/tags", e);
      }
    };
    fetchLanguages();
  }, []);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 300); // 300ms delay

    return () => {
      clearTimeout(handler);
    };
  }, [searchInput]);

  // Notify parent (App) to suggest sync when "Recently active" is selected
  useEffect(() => {
    if (typeof onSuggestSyncActiveChange === 'function') {
      onSuggestSyncActiveChange(filters.sort === 'recently-active');

      // If "recently active" is selected, trigger background sync
      if (filters.sort === 'recently-active') {
        // Trigger background sync through parent component
        // We'll use a small delay to ensure state is updated
        setTimeout(() => {
          const event = new CustomEvent('triggerBackgroundSync');
          window.dispatchEvent(event);
        }, 100);
      }
    }
  }, [filters.sort, onSuggestSyncActiveChange]);

  const fetchRepos = useCallback(async (pageNum, searchTermParam, currentFilters) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(pageNum),
        limit: '9',
        search: searchTermParam,
        type: currentFilters.type,
        language: currentFilters.language,
        sort: currentFilters.sort,
        filterLogic: currentFilters.filterLogic || 'or'
      });

      if (currentFilters.listIds && currentFilters.listIds.length > 0) {
        params.append('listIds', currentFilters.listIds.join(','));
      }
      if (currentFilters.tags && currentFilters.tags.length > 0) {
        params.append('tags', currentFilters.tags.join(','));
      }
      const res = await axios.get(`${API_BASE_URL}/api/repos?${params.toString()}`);
      setRepos(res.data.repos);
      setTotalPages(res.data.totalPages);
      setPage(res.data.currentPage);
    } catch (e) {
      setError('Failed to fetch repositories.');
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchLists = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/lists`);
      setLists(res.data);
    } catch (e) { console.error('Failed to fetch lists', e); }
  }, []);

  useEffect(() => {
    fetchLists();
  }, [fetchLists, dataVersion]);

  useEffect(() => {
    fetchRepos(1, debouncedSearch, filters);
  }, [debouncedSearch, filters, fetchRepos]);

  // When dataVersion changes (e.g., after a sync), refetch unless we're on 'recently-active'
  // This avoids overriding the user's choice immediately after selecting that sort.
  useEffect(() => {
    if (dataVersion > 0) {
      // Always refetch when dataVersion changes, even for 'recently-active'
      // This ensures we get the latest data after syncing
      fetchRepos(1, debouncedSearch, filters);
    }
  }, [dataVersion, filters.sort, debouncedSearch, fetchRepos]);

  // Memoized handlers: without these, every RepoCard re-rendered on each
  // keystroke / state change (memo below only helps with stable props)
  const updateRepoInState = useCallback((updatedRepo) => {
    setRepos(currentRepos => currentRepos.map(r => r.id === updatedRepo.id ? updatedRepo : r));
  }, []);

  const handleMoveRepo = useCallback(async (repoId, listId) => {
    try {
      const res = await axios.post(`${API_BASE_URL}/api/repos/${repoId}/move`, { listId });
      updateRepoInState(res.data);
      fetchLists();
    } catch (e) { alert('Failed to move repo'); }
  }, [updateRepoInState, fetchLists]);

  const handleAddTag = useCallback(async (repoId, tag) => {
    try {
      const res = await axios.post(`${API_BASE_URL}/api/repos/${repoId}/tags`, { tag });
      updateRepoInState(res.data);
    } catch (e) { alert('Failed to add tag'); }
  }, [updateRepoInState]);

  const onDeleteTag = useCallback(async (repoId, tag) => {
    try {
      const res = await axios.delete(`${API_BASE_URL}/api/repos/${repoId}/tags`, { data: { tag } });
      updateRepoInState(res.data);
    } catch (e) { alert('Failed to delete tag'); }
  }, [updateRepoInState]);

  const handleSuggestTags = useCallback(async (repoId) => {
    try {
      const res = await axios.post(`${API_BASE_URL}/api/repos/${repoId}/suggest-tags`);
      updateRepoInState(res.data);
    } catch (e) {
      alert('Failed to suggest new tags.');
      console.error('Failed to suggest tags', e);
    }
  }, [updateRepoInState]);

  const handleCreateList = useCallback(async (listName) => {
    if (!listName.trim()) return null;
    try {
      const res = await axios.post(`${API_BASE_URL}/api/lists`, { name: listName });
      fetchLists();
      return res.data;
    } catch (e) {
      showMessage(e.response?.data?.error || 'Failed to create list', 'Error', 'error');
      return null;
    }
  }, [fetchLists, showMessage]);

  const handleUnstar = useCallback(async (repoId) => {
    try {
      await axios.delete(`${API_BASE_URL}/api/repos/${repoId}/star`);
      setRepos(currentRepos => currentRepos.filter(r => r.id !== repoId));
    } catch (e) {
      showMessage('Failed to unstar repo', 'Error', 'error');
    }
  }, [showMessage]);

  const handleListClick = useCallback((listId) => {
    setFilters(prev => ({ ...prev, listIds: [listId] }));
  }, []);

  const handlePageChange = (event, value) => {
    fetchRepos(value, debouncedSearch, filters);
  };

  const handleTagClick = useCallback((tag) => {
    setSearchInput(tag);
  }, []);

  return (
    <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 4 }}>
        <TextField
          size="small"
          variant="outlined"
          placeholder="Search stars"
          value={searchInput}
          onChange={e => setSearchInput(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                {searchInput && (
                  <IconButton
                    aria-label="clear search"
                    onClick={() => setSearchInput('')}
                    edge="end"
                    size="small"
                  >
                    <ClearIcon />
                  </IconButton>
                )}
              </InputAdornment>
            )
          }}
          sx={(theme) => ({
            width: 300,
            '& .MuiOutlinedInput-root': {
              borderRadius: '6px',
              transition: theme.transitions.create(['box-shadow', 'border-color']),
              '& fieldset': {
                borderColor: theme.palette.mode === 'dark' ? 'rgba(240, 246, 252, 0.1)' : 'rgba(27, 31, 36, 0.15)',
              },
              '&:hover, &.Mui-focused': {
                boxShadow: `0 0 0 3px ${theme.palette.mode === 'dark' ? 'rgba(88, 166, 255, 0.25)' : 'rgba(25, 118, 210, 0.25)'}`,
                '& fieldset': {
                  borderColor: theme.palette.primary.main,
                }
              },
            },
          })}
        />
        <RepoFilters filters={filters} onFiltersChange={setFilters} languages={languages} lists={lists} allTags={allTags} tagColors={tagColors} onForceSync={onForceSync} />
      </Box>

      {loading && <Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}><CircularProgress /></Box>}
      {error && <Typography color="error">{error}</Typography>}

      {!loading && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr', lg: '1fr 1fr 1fr 1fr' }, gap: 2 }}>
            {repos.map(repo => (
              <RepoCard key={repo.id} repo={repo} lists={lists} onMoveRepo={handleMoveRepo} onAddTag={handleAddTag} onDeleteTag={onDeleteTag} onSuggestTags={handleSuggestTags} onCreateList={handleCreateList} onTagClick={handleTagClick} onUpdateRepo={updateRepoInState} onUnstar={handleUnstar} onListClick={handleListClick} tagColors={tagColors} showMessage={showMessage} showConfirm={showConfirm} />
            ))}
          </Box>
          {repos.length === 0 && <Typography sx={{ textAlign: 'center', mt: 8, color: 'text.secondary' }}>No repositories found. Try syncing your stars or refining your search.</Typography>}
          {totalPages > 1 && (
            <Stack spacing={2} sx={{ mt: 4, alignItems: 'center' }}>
              <Pagination count={totalPages} page={page} onChange={handlePageChange} />
            </Stack>
          )}
        </>
      )}
    </Container>
  );
}

function ListsPage({ dataVersion, onForceSync, onSuggestSyncActiveChange, tagColors, showMessage, showConfirm }) {
  const [lists, setLists] = useState([]);
  const [selectedListId, setSelectedListId] = useState(null);
  const [repos, setRepos] = useState([]);
  const [newListName, setNewListName] = useState('');
  const [newListColor, setNewListColor] = useState('#6366f1');
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [isCreateListDialogOpen, setCreateListDialogOpen] = useState(false);
  const [sortOrder, setSortOrder] = useState('name-asc');
  const [listSearchQuery, setListSearchQuery] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState({ 
    type: 'all', 
    language: 'all', 
    sort: 'recently-starred',
    tags: [],
    filterLogic: 'or'
  });
  const [languages, setLanguages] = useState([]);
  const [allTags, setAllTags] = useState([]);

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);

  const [editMenuAnchor, setEditMenuAnchor] = useState(null);
  const [listInFocus, setListInFocus] = useState(null);
  const [isRenameDialogOpen, setRenameDialogOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameColor, setRenameColor] = useState('#6366f1');
  const [isShareModalOpen, setShareModalOpen] = useState(false);
  const [syncingGistId, setSyncingGistId] = useState(null);

  // AI Organize state
  const [aiOrganizeModalOpen, setAiOrganizeModalOpen] = useState(false);
  const [aiOrganizeLoading, setAiOrganizeLoading] = useState(false);
  const [aiOrganizeProgress, setAiOrganizeProgress] = useState(0);
  const [aiOrganizeMessage, setAiOrganizeMessage] = useState('');
  const [aiOrganizeProposals, setAiOrganizeProposals] = useState([]);
  const [aiOrganizeScope, setAiOrganizeScope] = useState('unorganized'); // 'unorganized' or 'all'
  const [aiApplying, setAiApplying] = useState(false);

  const [unorganizedReposCount, setUnorganizedReposCount] = useState(0);

  useEffect(() => {
    if (aiOrganizeModalOpen && aiOrganizeScope === 'unorganized') {
      axios.get(`${API_BASE_URL}/api/repos/unorganized-count`)
        .then(res => setUnorganizedReposCount(res.data.count))
        .catch(console.error);
    }
  }, [aiOrganizeModalOpen, aiOrganizeScope, dataVersion]);

  const [listTab, setListTab] = useState('manual'); // 'manual' or 'ai'

  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [mergeSourceList, setMergeSourceList] = useState(null);
  const [mergeTargetListId, setMergeTargetListId] = useState('');

  const fetchLists = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/lists`);
      setLists(res.data);
      // Auto-select first list if none selected
      if (res.data.length > 0 && !selectedListId) {
        setSelectedListId(res.data[0].id);
      }
    } catch (e) { console.error(e); }
  }, [selectedListId]);

  useEffect(() => {
    if (typeof onSuggestSyncActiveChange === 'function') {
      onSuggestSyncActiveChange(filters.sort === 'recently-active');
      if (filters.sort === 'recently-active') {
        setTimeout(() => {
          const event = new CustomEvent('triggerBackgroundSync');
          window.dispatchEvent(event);
        }, 100);
      }
    }
  }, [filters.sort, onSuggestSyncActiveChange]);

  useEffect(() => {
    let intervalId;
    const checkAiStatus = async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/api/ai/organize/status`);
        const { isRunning, progress, results, error, message } = res.data;
        
        setAiOrganizeLoading(isRunning);
        setAiOrganizeProgress(progress);
        setAiOrganizeMessage(message);

        if (!isRunning && results && results.length > 0) {
          setAiOrganizeProposals(results);
        }
        
        if (error) {
          showMessage(error, 'AI Organization Error', 'error');
          await axios.post(`${API_BASE_URL}/api/ai/organize/clear`);
        }
      } catch (err) {
        console.error("Failed to check AI organize status", err);
      }
    };

    if (aiOrganizeLoading || aiOrganizeModalOpen || aiOrganizeProposals.length > 0) {
      checkAiStatus();
      intervalId = setInterval(checkAiStatus, 2000);
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [aiOrganizeLoading, aiOrganizeModalOpen, aiOrganizeProposals.length]);

  useEffect(() => {
    const fetchLanguages = async () => {
      try {
        const [langRes, tagRes] = await Promise.all([
          axios.get(`${API_BASE_URL}/api/languages`),
          axios.get(`${API_BASE_URL}/api/tags`)
        ]);
        setLanguages(langRes.data);
        setAllTags(tagRes.data);
      } catch (e) { console.error("Failed to fetch languages/tags", e); }
    };
    fetchLanguages();
    fetchLists();
  }, [fetchLists, dataVersion]);

  const filteredAndSortedLists = useMemo(() => {
    let filtered = lists.filter(l => l.name.toLowerCase().includes(listSearchQuery.toLowerCase()));

    // Filter by tab
    if (listTab === 'manual') {
      filtered = filtered.filter(l => !l.isAIGenerated);
    } else {
      filtered = filtered.filter(l => l.isAIGenerated);
    }

    const [sortBy, sortDir] = sortOrder.split('-');

    filtered.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'count') return (a.repoCount || 0) - (b.repoCount || 0);
      return 0;
    });

    if (sortDir === 'desc') filtered.reverse();
    return filtered;
  }, [lists, sortOrder, listSearchQuery, listTab]);

  const currentList = useMemo(() => lists.find(l => l.id === selectedListId), [lists, selectedListId]);

  const fetchReposForList = useCallback(async (listId, pageNum = 1, searchTermParam = '', currentFilters) => {
    if (!listId) return;
    setLoadingRepos(true);
    try {
      const params = new URLSearchParams({
        listId: String(listId),
        page: String(pageNum),
        limit: '6',
        search: searchTermParam,
        type: currentFilters.type,
        language: currentFilters.language,
        sort: currentFilters.sort,
      });
      const res = await axios.get(`${API_BASE_URL}/api/repos?${params.toString()}`);
      setRepos(res.data.repos);
      setTotalPages(res.data.totalPages);
      setPage(res.data.currentPage);
    } catch (e) {
      console.error('Failed to fetch repos for list', e);
    } finally {
      setLoadingRepos(false);
    }
  }, []);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 300);
    return () => clearTimeout(handler);
  }, [searchInput]);

  useEffect(() => {
    if (selectedListId) {
      fetchReposForList(selectedListId, 1, debouncedSearch, filters);
    }
  }, [selectedListId, debouncedSearch, filters, fetchReposForList, dataVersion]);

  const handleListClick = (listId) => {
    setSelectedListId(listId);
    setSearchInput('');
    setPage(1);
    setFilters(prev => ({ ...prev, type: 'all', language: 'all' }));
  };
  const handleToggleAutoSync = async (listId, enabled) => {
    try {
      const res = await axios.post(`${API_BASE_URL}/api/lists/${listId}/auto-sync`, { enabled });
      setLists(prev => prev.map(l => l.id === listId ? { ...l, autoSync: res.data.autoSync } : l));
      showMessage(`Auto-Sync ${enabled ? 'enabled' : 'disabled'} for "${res.data.name}"`, 'success');
    } catch (err) {
      console.error('Failed to toggle auto-sync:', err);
      showMessage('Failed to update auto-sync settings.', 'error');
    }
  };

  const handleManualGistSync = async (listId) => {
    setSyncingGistId(listId);
    try {
      await axios.post(`${API_BASE_URL}/api/lists/${listId}/sync-gist`);
      showMessage('Gist synced successfully!', 'success');
    } catch (err) {
      console.error('Manual sync failed:', err);
      showMessage('Failed to sync Gist.', 'error');
    } finally {
      setSyncingGistId(null);
    }
  };

  const handleCreateList = async (name, color = null) => {
    const listName = name || newListName;
    if (!listName.trim()) return null;
    try {
      const res = await axios.post(`${API_BASE_URL}/api/lists`, { 
        name: listName.trim(),
        color: color || newListColor
      });
      setNewListName('');
      setNewListColor('#6366f1');
      fetchLists();
      setCreateListDialogOpen(false);
      setSelectedListId(res.data.id);
      return res.data;
    } catch (e) {
      showMessage(e.response?.data?.error || 'Failed to create list', 'Error', 'error');
      return null;
    }
  };

  const handleAIOrganize = async () => {
    try {
      await axios.post(`${API_BASE_URL}/api/ai/organize`, { scope: aiOrganizeScope });
      setAiOrganizeLoading(true);
      setAiOrganizeProposals([]);
    } catch (e) {
      showMessage(e.response?.data?.error || e.response?.data?.message || 'AI Organization start failed', 'Error', 'error');
    }
  };

  const handleApplyAIOrganize = async () => {
    setAiApplying(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/ai/organize/apply`, { lists: aiOrganizeProposals });
      showMessage(`Success: Created ${res.data.created} lists and assigned ${res.data.assigned} repos.`, 'success');
      await axios.post(`${API_BASE_URL}/api/ai/organize/clear`);
      setAiOrganizeProposals([]);
      setAiOrganizeModalOpen(false);
      setListTab('ai'); // Switch to AI tab to see results
      fetchLists();
    } catch (e) {
      showMessage(e.response?.data?.error || 'Failed to apply AI organization', 'Error', 'error');
    } finally {
      setAiApplying(false);
    }
  };

  const handleClearAIOrganize = async () => {
    try {
      await axios.post(`${API_BASE_URL}/api/ai/organize/clear`);
    } catch (e) { console.error(e); }
    setAiOrganizeProposals([]);
    setAiOrganizeModalOpen(false);
  };

  const updateRepoInState = (updatedRepo) => {
    setRepos(currentRepos => currentRepos.map(r => r.id === updatedRepo.id ? updatedRepo : r));
  };

  const handleMoveRepo = async (repoId, listId) => {
    try {
      const res = await axios.post(`${API_BASE_URL}/api/repos/${repoId}/move`, { listId });
      const updatedRepo = res.data;
      if (selectedListId && !updatedRepo.listIds?.includes(selectedListId)) {
        setRepos(currentRepos => currentRepos.filter(r => r.id !== repoId));
        setLists(prev => prev.map(l => {
          if (l.id === selectedListId) return { ...l, repoCount: l.repoCount - 1 };
          if (l.id === listId) return { ...l, repoCount: l.repoCount + 1 };
          return l;
        }));
      } else {
        updateRepoInState(updatedRepo);
      }
    } catch (e) { showMessage('Failed to move repository', 'Error', 'error'); }
  };

  const handleRenameList = async () => {
    if (!listInFocus || !renameValue.trim()) return;
    try {
      await axios.put(`${API_BASE_URL}/api/lists/${listInFocus.id}`, { name: renameValue.trim(), color: renameColor });
      fetchLists();
      setRenameDialogOpen(false);
      setListInFocus(null);
    } catch (e) { showMessage('Failed to rename list', 'Error', 'error'); }
  };

  const handleDeleteList = async (listId) => {
    showConfirm('Are you sure you want to delete this list? Repositories will NOT be deleted, only removed from this list.', async () => {
      try {
        await axios.delete(`${API_BASE_URL}/api/lists/${listId}`);
        if (selectedListId === listId) setSelectedListId(null);
        fetchLists();
      } catch (e) { showMessage('Failed to delete list', 'Error', 'error'); }
    });
  };

  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(new Set());

  const handleToggleBulkMode = () => {
    setBulkSelectMode(prev => !prev);
    setBulkSelectedIds(new Set());
  };

  const handleBulkToggleItem = (id: string) => {
    setBulkSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBulkSelectAll = () => {
    if (bulkSelectedIds.size === filteredAndSortedLists.length) {
      setBulkSelectedIds(new Set());
    } else {
      setBulkSelectedIds(new Set(filteredAndSortedLists.map(l => l.id)));
    }
  };

  const handleBulkDeleteLists = async () => {
    const ids = Array.from(bulkSelectedIds);
    if (ids.length === 0) return;
    showConfirm(`Delete ${ids.length} selected list${ids.length > 1 ? 's' : ''}? Repositories will NOT be deleted.`, async () => {
      try {
        await axios.post(`${API_BASE_URL}/api/lists/bulk-delete`, { ids });
        if (ids.includes(selectedListId)) setSelectedListId(null);
        setBulkSelectedIds(new Set());
        setBulkSelectMode(false);
        fetchLists();
        showMessage(`${ids.length} list${ids.length > 1 ? 's' : ''} deleted successfully`, 'Success', 'success');
      } catch (e) { showMessage('Failed to delete selected lists', 'Error', 'error'); }
    });
  };

  const handleMergeLists = async () => {
    if (!mergeSourceList || !mergeTargetListId) return;
    try {
      await axios.post(`${API_BASE_URL}/api/lists/${mergeTargetListId}/merge`, { sourceId: mergeSourceList.id });
      fetchLists();
      setMergeDialogOpen(false);
      setMergeSourceList(null);
      setMergeTargetListId('');
      if (selectedListId === mergeSourceList.id) setSelectedListId(mergeTargetListId);
      showMessage('Lists merged successfully', 'Success', 'success');
    } catch (e) { 
      showMessage(e.response?.data?.error || 'Failed to merge lists', 'Error', 'error'); 
    }
  };

  const handleToggleListType = async (list) => {
    try {
      await axios.put(`${API_BASE_URL}/api/lists/${list.id}`, { isAIGenerated: !list.isAIGenerated });
      fetchLists();
      showMessage(`Moved to ${!list.isAIGenerated ? 'AI Generated' : 'My Lists'}`, 'Success', 'success');
    } catch (e) { showMessage('Failed to move list', 'Error', 'error'); }
  };

  const handleUnstarRepo = async (repoId) => {
    try {
      await axios.delete(`${API_BASE_URL}/api/repos/${repoId}/star`);
      setRepos(currentRepos => currentRepos.filter(r => r.id !== repoId));
      setLists(prev => prev.map(l => l.id === selectedListId ? { ...l, repoCount: l.repoCount - 1 } : l));
    } catch (e) { showMessage('Failed to unstar repo', 'Error', 'error'); }
  };

  return (
    <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }}>
      <Grid container spacing={3}>
        {/* Sidebar */}
        <Grid item xs={12} md={3.5} lg={3}>
          <Paper 
            variant="outlined" 
            sx={{ 
              p: 2, 
              borderRadius: '20px', 
              bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(22, 27, 34, 0.5)' : 'rgba(255, 255, 255, 0.8)',
              backdropFilter: 'blur(10px)',
              position: 'sticky',
              top: 100,
              maxHeight: 'calc(100vh - 140px)',
              display: 'flex',
              flexDirection: 'column'
            }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, px: 1 }}>
              <Typography variant="h6" sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
                <CollectionsIcon color="primary" /> Lists
              </Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Tooltip title={aiOrganizeLoading ? "AI Organization in progress..." : "AI Auto-Organize"}>
                  <IconButton 
                    size="small" 
                    onClick={() => setAiOrganizeModalOpen(true)} 
                    color={aiOrganizeLoading ? "warning" : aiOrganizeProposals.length ? "success" : "secondary"}
                    disabled={bulkSelectMode}
                  >
                    {aiOrganizeLoading ? <CircularProgress size={20} color="warning" /> : <AutoAwesomeIcon />}
                  </IconButton>
                </Tooltip>
                {!bulkSelectMode && (
                  <Tooltip title="New List">
                    <IconButton size="small" onClick={() => setCreateListDialogOpen(true)} color="primary">
                      <AddIcon />
                    </IconButton>
                  </Tooltip>
                )}
                <Tooltip title={bulkSelectMode ? "Cancel Selection" : "Select & Delete Lists"}>
                  <IconButton 
                    size="small" 
                    onClick={handleToggleBulkMode} 
                    color={bulkSelectMode ? 'error' : 'default'}
                    sx={bulkSelectMode ? { bgcolor: (theme) => alpha(theme.palette.error.main, 0.1) } : {}}
                  >
                    {bulkSelectMode ? <CloseIcon fontSize="small" /> : <DeleteSweepIcon fontSize="small" />}
                  </IconButton>
                </Tooltip>
              </Box>
            </Box>

            <TextField
              fullWidth
              size="small"
              placeholder="Filter lists..."
              value={listSearchQuery}
              onChange={(e) => setListSearchQuery(e.target.value)}
              sx={{ mb: 1 }}
              InputProps={{
                startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
                sx: { borderRadius: '12px' }
              }}
            />

            <Tabs 
              value={listTab} 
              onChange={(e, v) => setListTab(v)} 
              variant="fullWidth" 
              sx={{ mb: 2, minHeight: 36, '& .MuiTab-root': { minHeight: 36, fontSize: '0.75rem', fontWeight: 700 } }}
            >
              <Tab label="My Lists" value="manual" />
              <Tab label="AI Generated" value="ai" />
            </Tabs>

            {bulkSelectMode && filteredAndSortedLists.length > 0 && (
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, mb: 1, py: 0.5, bgcolor: (theme) => alpha(theme.palette.error.main, 0.06), borderRadius: '10px' }}>
                <FormControlLabel
                  control={
                    <Checkbox 
                      size="small"
                      checked={bulkSelectedIds.size === filteredAndSortedLists.length && filteredAndSortedLists.length > 0}
                      indeterminate={bulkSelectedIds.size > 0 && bulkSelectedIds.size < filteredAndSortedLists.length}
                      onChange={handleBulkSelectAll}
                      color="error"
                    />
                  }
                  label={<Typography variant="caption" fontWeight={700}>Select All</Typography>}
                  sx={{ m: 0 }}
                />
                <Chip 
                  label={`${bulkSelectedIds.size} selected`} 
                  size="small" 
                  color={bulkSelectedIds.size > 0 ? 'error' : 'default'} 
                  variant="outlined"
                  sx={{ fontSize: '0.7rem', height: 22 }}
                />
              </Box>
            )}

            <Box sx={{ flexGrow: 1, overflowY: 'auto', mx: -1, px: 1 }}>
              <List disablePadding>
                {filteredAndSortedLists.map((list) => (
                  <ListItem
                    key={list.id}
                    disablePadding
                    sx={{ mb: 0.5 }}
                    secondaryAction={bulkSelectMode ? (
                      <Checkbox
                        edge="end"
                        size="small"
                        checked={bulkSelectedIds.has(list.id)}
                        onChange={() => handleBulkToggleItem(list.id)}
                        color="error"
                        sx={{ mr: -1 }}
                      />
                    ) : undefined}
                  >
                    <ListItemButton
                      selected={!bulkSelectMode && selectedListId === list.id}
                      onClick={() => bulkSelectMode ? handleBulkToggleItem(list.id) : handleListClick(list.id)}
                      sx={{
                        borderRadius: '12px',
                        py: 1,
                        pr: bulkSelectMode ? 5 : 1,
                        transition: 'all 0.2s ease',
                        borderLeft: '4px solid transparent',
                        ...(!bulkSelectMode && selectedListId === list.id && {
                          borderLeftColor: list.color || 'primary.main',
                          bgcolor: (theme) => alpha(list.color || theme.palette.primary.main, 0.1),
                          '&:hover': { bgcolor: (theme) => alpha(list.color || theme.palette.primary.main, 0.2) }
                        }),
                        ...(bulkSelectMode && bulkSelectedIds.has(list.id) && {
                          bgcolor: (theme) => alpha(theme.palette.error.main, 0.08),
                          borderLeftColor: 'error.main',
                        })
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <FolderIcon sx={{ color: bulkSelectMode && bulkSelectedIds.has(list.id) ? 'error.main' : (list.color || 'text.secondary'), opacity: (!bulkSelectMode && selectedListId === list.id) || (bulkSelectMode && bulkSelectedIds.has(list.id)) ? 1 : 0.5 }} />
                      </ListItemIcon>
                      <ListItemText 
                        primary={
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            {list.name}
                            {!bulkSelectMode && list.autoSync && list.gistId && (
                              <Tooltip title="Auto-syncing to Gist">
                                <CloudSyncIcon sx={{ fontSize: 14, color: 'primary.main', opacity: 0.8 }} />
                              </Tooltip>
                            )}
                          </Box>
                        } 
                        primaryTypographyProps={{ 
                          variant: 'body2', 
                          fontWeight: (!bulkSelectMode && selectedListId === list.id) ? 700 : 500,
                          sx: { 
                            overflow: 'hidden', 
                            textOverflow: 'ellipsis', 
                            whiteSpace: 'nowrap',
                            color: bulkSelectMode && bulkSelectedIds.has(list.id) ? 'error.main' : (selectedListId === list.id ? 'text.primary' : 'text.secondary')
                          } 
                        }} 
                      />
                      {!bulkSelectMode && (
                        <Chip 
                          label={list.repoCount} 
                          size="small" 
                          variant={selectedListId === list.id ? "filled" : "outlined"}
                          color={selectedListId === list.id ? "primary" : "default"}
                          sx={{ height: 20, fontSize: '0.65rem', fontWeight: 700, ml: 1, opacity: 0.8 }}
                        />
                      )}
                    </ListItemButton>
                  </ListItem>
                ))}
              </List>
            </Box>

            {/* Bulk Delete Action Bar */}
            {bulkSelectMode && (
              <Box sx={{ pt: 1.5, borderTop: '1px solid', borderColor: 'divider', mt: 1 }}>
                <Button
                  fullWidth
                  variant="contained"
                  color="error"
                  size="small"
                  disabled={bulkSelectedIds.size === 0}
                  startIcon={<DeleteIcon />}
                  onClick={handleBulkDeleteLists}
                  sx={{ borderRadius: '10px', textTransform: 'none', fontWeight: 700 }}
                >
                  {bulkSelectedIds.size === 0 ? 'Select lists to delete' : `Delete ${bulkSelectedIds.size} List${bulkSelectedIds.size > 1 ? 's' : ''}`}
                </Button>
              </Box>
            )}
          </Paper>
        </Grid>

        {/* Main Content */}
        <Grid item xs={12} md={8.5} lg={9}>
          {currentList ? (
            <Fade in={!!currentList}>
              <Box>
                {/* Hero Header */}
                <Box sx={{ mb: 4, px: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                    <Typography variant="h3" sx={{ fontWeight: 900, color: 'text.primary', letterSpacing: '-0.02em' }}>
                      {currentList.name}
                    </Typography>
                    
                    <Stack direction="row" spacing={1}>
                      <Tooltip title="Share Stack">
                        <IconButton 
                          onClick={() => {
                            setListInFocus(currentList);
                            setShareModalOpen(true);
                          }}
                          sx={{ bgcolor: (theme) => alpha(theme.palette.primary.main, 0.1), '&:hover': { bgcolor: (theme) => alpha(theme.palette.primary.main, 0.2) } }}
                        >
                          <ShareIcon fontSize="small" color="primary" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Rename List">
                        <IconButton 
                          onClick={() => {
                            setListInFocus(currentList);
                            setRenameValue(currentList.name);
                            setRenameColor(currentList.color || '#6366f1');
                            setRenameDialogOpen(true);
                          }}
                          sx={{ bgcolor: (theme) => alpha(theme.palette.text.primary, 0.05), '&:hover': { bgcolor: (theme) => alpha(theme.palette.text.primary, 0.1) } }}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={currentList.isAIGenerated ? "Move to My Lists" : "Move to AI Generated"}>
                        <IconButton 
                          onClick={() => handleToggleListType(currentList)}
                          sx={{ bgcolor: (theme) => alpha(theme.palette.secondary.main, 0.1), '&:hover': { bgcolor: (theme) => alpha(theme.palette.secondary.main, 0.2) } }}
                        >
                          <SwapHorizIcon fontSize="small" color="secondary" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Merge Into Another List">
                        <IconButton 
                          onClick={() => {
                            setMergeSourceList(currentList);
                            setMergeTargetListId('');
                            setMergeDialogOpen(true);
                          }}
                          sx={{ bgcolor: (theme) => alpha(theme.palette.info.main, 0.1), '&:hover': { bgcolor: (theme) => alpha(theme.palette.info.main, 0.2) } }}
                        >
                          <MergeIcon fontSize="small" color="info" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete List">
                        <IconButton 
                          onClick={() => handleDeleteList(currentList.id)}
                          sx={{ bgcolor: (theme) => alpha(theme.palette.error.main, 0.1), '&:hover': { bgcolor: (theme) => alpha(theme.palette.error.main, 0.2) } }}
                        >
                          <DeleteIcon fontSize="small" color="error" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </Box>
                  <Stack direction="row" spacing={2} alignItems="center">
                    <Chip 
                      icon={<CollectionsIcon style={{ fontSize: 16 }} />} 
                      label={`${currentList.repoCount} Repositories`} 
                      variant="outlined" 
                      sx={{ borderRadius: '8px', fontWeight: 600 }} 
                    />
                    {currentList.gistId && (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 'auto !important' }}>
                        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
                          Auto-Sync to Gist
                        </Typography>
                        <Switch 
                          size="small" 
                          checked={!!currentList.autoSync} 
                          onChange={(e) => handleToggleAutoSync(currentList.id, e.target.checked)}
                          color="primary"
                        />
                        <Tooltip title={syncingGistId === currentList.id ? "Syncing..." : "Sync to Gist now"}>
                          <IconButton 
                            size="small" 
                            onClick={() => handleManualGistSync(currentList.id)}
                            disabled={syncingGistId === currentList.id}
                          >
                            <SyncIcon sx={{ 
                              fontSize: 16, 
                              opacity: syncingGistId === currentList.id ? 0.3 : 0.8,
                              animation: syncingGistId === currentList.id ? 'spin 1s linear infinite' : 'none'
                            }} />
                          </IconButton>
                        </Tooltip>
                      </Box>
                    )}

                  </Stack>
                </Box>

                {/* Filters Row */}
                <Paper 
                  variant="outlined" 
                  sx={{ 
                    p: 1.5, 
                    mb: 3, 
                    borderRadius: '16px', 
                    display: 'flex', 
                    flexWrap: 'wrap', 
                    gap: 2, 
                    alignItems: 'center',
                    bgcolor: 'background.paper'
                  }}
                >
                  <TextField
                    size="small"
                    placeholder="Search in this list..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                    sx={{ flexGrow: 1, minWidth: 200 }}
                    InputProps={{
                      startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment>,
                      sx: { borderRadius: '12px' }
                    }}
                  />
                  <RepoFilters 
                    filters={filters} 
                    onFiltersChange={setFilters} 
                    languages={languages} 
                    lists={lists} 
                    allTags={allTags} 
                    tagColors={tagColors}
                    onForceSync={onForceSync} 
                    hideLists={true} 
                  />
                </Paper>

                {/* Repos Grid */}
                {loadingRepos ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
                    <CircularProgress />
                  </Box>
                ) : repos.length === 0 ? (
                  <Paper variant="outlined" sx={{ p: 10, textAlign: 'center', borderRadius: '24px' }}>
                    <FolderIcon sx={{ fontSize: 80, color: 'text.secondary', opacity: 0.2, mb: 2 }} />
                    <Typography variant="h6">This list is empty</Typography>
                    <Typography variant="body2" color="text.secondary">
                      Move repositories here from the Home page.
                    </Typography>
                  </Paper>
                ) : (
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr', lg: '1fr 1fr 1fr 1fr' }, gap: 2 }}>
                    {repos.map(repo => (
                      <RepoCard 
                        key={repo.id} 
                        repo={repo} 
                        lists={lists} 
                        onMoveRepo={handleMoveRepo} 
                        onAddTag={(id, tag) => axios.post(`${API_BASE_URL}/api/repos/${id}/tags`, { tag }).then(res => updateRepoInState(res.data))}
                        onDeleteTag={(id, tag) => axios.delete(`${API_BASE_URL}/api/repos/${id}/tags`, { data: { tag } }).then(res => updateRepoInState(res.data))}
                        onSuggestTags={(id) => axios.post(`${API_BASE_URL}/api/repos/${id}/suggest-tags`).then(res => updateRepoInState(res.data))}
                        onCreateList={handleCreateList} 
                        onTagClick={(tag) => setSearchInput(tag)} 
                        onUpdateRepo={updateRepoInState} 
                        onUnstar={handleUnstarRepo} 
                        onListClick={handleListClick} 
                        tagColors={tagColors} 
                        showMessage={showMessage} 
                        showConfirm={showConfirm} 
                      />
                    ))}
                  </Box>
                )}

                {/* Pagination */}
                {totalPages > 1 && (
                  <Stack spacing={2} sx={{ mt: 4, alignItems: 'center' }}>
                    <Pagination 
                      count={totalPages} 
                      page={page} 
                      onChange={(e, v) => fetchReposForList(selectedListId, v, debouncedSearch, filters)} 
                      color="primary"
                    />
                  </Stack>
                )}
              </Box>
            </Fade>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '60vh', opacity: 0.5 }}>
              <CollectionsIcon sx={{ fontSize: 100, mb: 2 }} />
              <Typography variant="h5">Select a list to view repositories</Typography>
            </Box>
          )}
        </Grid>
      </Grid>

      {/* Menus & Dialogs */}
      {/* Menu is no longer used, actions moved to header */}

      <Dialog open={aiOrganizeModalOpen} onClose={() => setAiOrganizeModalOpen(false)} fullWidth maxWidth="md" sx={{ '& .MuiPaper-root': { borderRadius: '16px' } }}>
        <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
          <AutoAwesomeIcon color="secondary" /> AI Auto-Organize Stars
        </DialogTitle>
        <DialogContent dividers>
          {!aiOrganizeProposals.length && !aiOrganizeLoading && (
            <Box>
              <Typography variant="body1" paragraph>
                Use AI to automatically group your starred repositories into meaningful lists based on their descriptions, topics, and languages.
              </Typography>
              <FormControl fullWidth margin="normal">
                <InputLabel>Scope</InputLabel>
                <Select
                  value={aiOrganizeScope}
                  label="Scope"
                  onChange={(e) => setAiOrganizeScope(e.target.value)}
                >
                  <MenuItem value="unorganized">Only Unorganized Repositories</MenuItem>
                  <MenuItem value="all">All Repositories (Max 100)</MenuItem>
                </Select>
              </FormControl>
              {aiOrganizeScope === 'unorganized' && (
                <Alert severity="info" sx={{ mt: 2, borderRadius: '12px' }}>
                  You have <strong>{unorganizedReposCount}</strong> unorganized repositories.
                </Alert>
              )}
            </Box>
          )}

          {aiOrganizeLoading && (
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', my: 4 }}>
              <CircularProgress variant="determinate" value={aiOrganizeProgress} size={60} color="secondary" />
              <Typography variant="h6" sx={{ mt: 2 }}>{aiOrganizeProgress}%</Typography>
              <Typography variant="body2" sx={{ mt: 1 }}>{aiOrganizeMessage || 'Analyzing repositories... This runs in the background.'}</Typography>
            </Box>
          )}

          {aiOrganizeProposals.length > 0 && !aiOrganizeLoading && (
            <Box>
              <Typography variant="subtitle1" gutterBottom fontWeight={600}>
                AI Suggested Lists
              </Typography>
              <Typography variant="body2" color="text.secondary" paragraph>
                Review the proposed organization. You can apply it immediately, and manually tweak it later.
              </Typography>
              <Grid container spacing={2}>
                {aiOrganizeProposals.map((list, i) => (
                  <Grid item xs={12} sm={6} key={i}>
                    <Card variant="outlined" sx={{ height: '100%' }}>
                      <CardContent>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                          <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: list.color }} />
                          <Typography variant="subtitle2" fontWeight={700}>{list.name}</Typography>
                        </Box>
                        <Typography variant="body2" color="text.secondary">
                          {list.repos.length} repositories
                        </Typography>
                        <Box sx={{ mt: 1, maxHeight: 100, overflowY: 'auto' }}>
                          <List dense disablePadding>
                            {list.repos.slice(0, 5).map(r => (
                              <ListItem key={r.id} disablePadding>
                                <ListItemText primary={r.full_name} primaryTypographyProps={{ variant: 'caption', noWrap: true }} />
                              </ListItem>
                            ))}
                            {list.repos.length > 5 && (
                              <ListItem disablePadding>
                                <ListItemText primary={`+ ${list.repos.length - 5} more...`} primaryTypographyProps={{ variant: 'caption', color: 'text.secondary' }} />
                              </ListItem>
                            )}
                          </List>
                        </Box>
                      </CardContent>
                    </Card>
                  </Grid>
                ))}
              </Grid>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          {aiOrganizeProposals.length > 0 && !aiOrganizeLoading ? (
            <Button onClick={handleClearAIOrganize} color="error">Discard Results</Button>
          ) : (
            <Button onClick={() => setAiOrganizeModalOpen(false)}>Cancel</Button>
          )}
          
          {!aiOrganizeProposals.length && !aiOrganizeLoading ? (
            <Button onClick={handleAIOrganize} variant="contained" color="secondary" disableElevation startIcon={<AutoAwesomeIcon />}>
              Start AI Analysis
            </Button>
          ) : aiOrganizeProposals.length > 0 && !aiOrganizeLoading ? (
            <Button onClick={handleApplyAIOrganize} disabled={aiApplying} variant="contained" color="primary" disableElevation>
              {aiApplying ? 'Applying...' : 'Apply Organization'}
            </Button>
          ) : (
            <Button onClick={() => setAiOrganizeModalOpen(false)} variant="contained" color="primary">
              Run in Background
            </Button>
          )}
        </DialogActions>
      </Dialog>

      {/* Merge Lists Dialog */}
      <Dialog open={mergeDialogOpen} onClose={() => setMergeDialogOpen(false)} maxWidth="xs" fullWidth sx={{ '& .MuiPaper-root': { borderRadius: '24px' } }}>
        <DialogTitle sx={{ fontWeight: 900, pb: 1 }}>Merge Lists</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 3 }}>
            This will move all repositories from <strong>{mergeSourceList?.name}</strong> into the selected target list, and then delete the source list.
          </DialogContentText>
          <FormControl fullWidth variant="outlined">
            <InputLabel>Target List</InputLabel>
            <Select
              value={mergeTargetListId}
              label="Target List"
              onChange={(e) => setMergeTargetListId(e.target.value)}
            >
              {lists.filter(l => l.id !== mergeSourceList?.id).map(l => (
                <MenuItem key={l.id} value={l.id}>{l.name} ({l.repoCount} repos)</MenuItem>
              ))}
            </Select>
          </FormControl>
        </DialogContent>
        <DialogActions sx={{ p: 3, pt: 1 }}>
          <Button onClick={() => setMergeDialogOpen(false)}>Cancel</Button>
          <Button 
            onClick={handleMergeLists} 
            variant="contained" 
            color="primary" 
            disabled={!mergeTargetListId}
            sx={{ borderRadius: '12px', px: 3 }}
          >
            Merge Lists
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={isRenameDialogOpen} onClose={() => setRenameDialogOpen(false)} fullWidth maxWidth="xs" sx={{ '& .MuiPaper-root': { borderRadius: '16px' } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>Edit List</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="List Name"
            fullWidth
            variant="outlined"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            sx={{ mt: 1, '& .MuiOutlinedInput-root': { borderRadius: '12px' } }}
          />
          <Box sx={{ mt: 2 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1, fontWeight: 600 }}>List Color</Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              {['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#94a3b8'].map(c => (
                <Box
                  key={c}
                  onClick={() => setRenameColor(c)}
                  sx={{
                    width: 28, height: 28, borderRadius: '50%', bgcolor: c, cursor: 'pointer',
                    border: renameColor === c ? '3px solid white' : '3px solid transparent',
                    outline: renameColor === c ? `2px solid ${c}` : 'none',
                    transition: 'transform 0.15s', '&:hover': { transform: 'scale(1.2)' }
                  }}
                />
              ))}
            </Box>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2, pt: 0 }}>
          <Button onClick={() => setRenameDialogOpen(false)}>Cancel</Button>
          <Button onClick={handleRenameList} variant="contained" disabled={!renameValue.trim()}>Save</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={isCreateListDialogOpen} onClose={() => setCreateListDialogOpen(false)} fullWidth maxWidth="xs" sx={{ '& .MuiPaper-root': { borderRadius: '16px' } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>Create New List</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="List Name"
            fullWidth
            variant="outlined"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            sx={{ mt: 1, '& .MuiOutlinedInput-root': { borderRadius: '12px' } }}
          />
          <Box sx={{ mt: 2 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1, fontWeight: 600 }}>List Color</Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              {['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#94a3b8'].map(c => (
                <Box
                  key={c}
                  onClick={() => setNewListColor(c)}
                  sx={{
                    width: 28, height: 28, borderRadius: '50%', bgcolor: c, cursor: 'pointer',
                    border: newListColor === c ? '3px solid white' : '3px solid transparent',
                    outline: newListColor === c ? `2px solid ${c}` : 'none',
                    transition: 'transform 0.15s', '&:hover': { transform: 'scale(1.2)' }
                  }}
                />
              ))}
            </Box>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2, pt: 0 }}>
          <Button onClick={() => setCreateListDialogOpen(false)}>Cancel</Button>
          <Button onClick={() => handleCreateList()} variant="contained" disabled={!newListName.trim()}>Create</Button>
        </DialogActions>
      </Dialog>

      <ShareModal 
        open={isShareModalOpen} 
        onClose={() => setShareModalOpen(false)} 
        list={listInFocus} 
        onPublished={fetchLists}
      />
    </Container>
  );
}

function SelectiveExportDialog({ open, onClose, lists }) {
  const [selectedLists, setSelectedLists] = useState([]);
  const [tab, setTab] = useState(0); // 0: My Lists, 1: AI Generated
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open) {
      setSelectedLists([]);
      setSearch('');
      setTab(0);
    }
  }, [open]);

  const myLists = useMemo(() => lists.filter(l => !l.isAIGenerated), [lists]);
  const aiLists = useMemo(() => lists.filter(l => !!l.isAIGenerated), [lists]);
  const currentTabLists = tab === 0 ? myLists : aiLists;

  const filteredLists = useMemo(() => {
    if (!search.trim()) return currentTabLists;
    return currentTabLists.filter(l => l.name.toLowerCase().includes(search.toLowerCase()));
  }, [currentTabLists, search]);

  const handleToggle = (listId) => {
    setSelectedLists(prev =>
      prev.includes(listId) ? prev.filter(id => id !== listId) : [...prev, listId]
    );
  };

  const handleSelectAllTab = () => {
    const tabIds = filteredLists.map(l => l.id);
    const allSelected = tabIds.every(id => selectedLists.includes(id));
    if (allSelected) {
      setSelectedLists(prev => prev.filter(id => !tabIds.includes(id)));
    } else {
      setSelectedLists(prev => [...new Set([...prev, ...tabIds])]);
    }
  };

  const tabAllSelected = filteredLists.length > 0 && filteredLists.every(l => selectedLists.includes(l.id));
  const tabSomeSelected = filteredLists.some(l => selectedLists.includes(l.id)) && !tabAllSelected;

  const handleExport = async () => {
    if (selectedLists.length === 0) return;
    try {
      const response = await axios.post(`${API_BASE_URL}/api/export/selective`, {
        listIds: selectedLists
      }, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'starwise_selective_backup.json');
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
      onClose();
    } catch (error) {
      console.error('Selective export failed', error);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" sx={{ '& .MuiPaper-root': { borderRadius: '20px' } }}>
      {/* Header */}
      <Box sx={{ px: 3, pt: 3, pb: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '-0.01em' }}>Selective Export</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Choose lists to include in the export. Only repositories in selected lists will be included.
        </Typography>
      </Box>

      <DialogContent sx={{ p: 0 }}>
        {/* Tabs */}
        <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', px: 3 }}>
          <Tabs
            value={tab}
            onChange={(_, v) => { setTab(v); setSearch(''); }}
            sx={{ minHeight: 44, '& .MuiTab-root': { minHeight: 44, fontSize: '0.8rem', fontWeight: 700 } }}
          >
            <Tab label={`My Lists (${myLists.length})`} />
            <Tab label={`AI Generated (${aiLists.length})`} />
          </Tabs>
        </Box>

        <Box sx={{ px: 3, pt: 2, pb: 1 }}>
          {/* Search */}
          <TextField
            fullWidth
            size="small"
            placeholder="Search lists..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            InputProps={{
              startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
              endAdornment: search && (
                <InputAdornment position="end">
                  <IconButton size="small" onClick={() => setSearch('')}><ClearIcon fontSize="small" /></IconButton>
                </InputAdornment>
              ),
              sx: { borderRadius: '12px' }
            }}
            sx={{ mb: 1.5 }}
          />

          {/* Select All for tab */}
          {filteredLists.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 0.5, mb: 1 }}>
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={tabAllSelected}
                    indeterminate={tabSomeSelected}
                    onChange={handleSelectAllTab}
                    color="primary"
                  />
                }
                label={<Typography variant="caption" fontWeight={700}>Select All in Tab</Typography>}
                sx={{ m: 0 }}
              />
              <Chip
                label={`${selectedLists.length} of ${lists.length} selected`}
                size="small"
                color={selectedLists.length > 0 ? 'primary' : 'default'}
                variant="outlined"
                sx={{ fontSize: '0.7rem', height: 22 }}
              />
            </Box>
          )}
        </Box>

        {/* List */}
        <Box sx={{ maxHeight: 320, overflowY: 'auto', px: 2, pb: 2 }}>
          <List dense disablePadding>
            {filteredLists.map(list => {
              const isSelected = selectedLists.includes(list.id);
              return (
                <ListItem key={list.id} disablePadding sx={{ mb: 0.5 }}>
                  <ListItemButton
                    onClick={() => handleToggle(list.id)}
                    sx={{
                      borderRadius: '12px',
                      py: 1,
                      transition: 'all 0.15s ease',
                      bgcolor: isSelected ? (theme) => alpha(list.color || theme.palette.primary.main, 0.08) : 'transparent',
                      border: '1px solid',
                      borderColor: isSelected ? (list.color || 'primary.main') : 'transparent',
                      '&:hover': {
                        bgcolor: (theme) => alpha(list.color || theme.palette.primary.main, 0.1),
                        borderColor: list.color || 'primary.main',
                      }
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: 34 }}>
                      <Checkbox
                        edge="start"
                        checked={isSelected}
                        tabIndex={-1}
                        disableRipple
                        size="small"
                        sx={{
                          p: 0,
                          color: list.color || 'primary.main',
                          '&.Mui-checked': { color: list.color || 'primary.main' }
                        }}
                      />
                    </ListItemIcon>
                    {list.color && (
                      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: list.color, flexShrink: 0, mr: 1.5, border: '1px solid rgba(128,128,128,0.3)' }} />
                    )}
                    <ListItemText
                      primary={list.name}
                      secondary={`${list.repoCount} repos`}
                      primaryTypographyProps={{
                        variant: 'body2',
                        fontWeight: isSelected ? 700 : 400,
                        color: isSelected ? (list.color || 'primary.main') : 'text.primary'
                      }}
                      secondaryTypographyProps={{ variant: 'caption' }}
                    />
                  </ListItemButton>
                </ListItem>
              );
            })}
            {filteredLists.length === 0 && (
              <Box sx={{ py: 5, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  {search ? 'No matching lists.' : 'No lists in this tab.'}
                </Typography>
              </Box>
            )}
          </List>
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid', borderColor: 'divider', gap: 1 }}>
        <Button onClick={onClose} color="inherit" sx={{ borderRadius: '10px' }}>Cancel</Button>
        <Button
          onClick={handleExport}
          variant="contained"
          disabled={selectedLists.length === 0}
          startIcon={<FileDownloadIcon />}
          sx={{ borderRadius: '10px', px: 3, fontWeight: 700 }}
        >
          Export {selectedLists.length > 0 ? `${selectedLists.length} List${selectedLists.length > 1 ? 's' : ''}` : 'Selected'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}


function BackupsPage({ showMessage, showConfirm, lists }) {
  const [backups, setBackups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRepo, setSelectedRepo] = useState(null);
  const [versionsDialogOpen, setVersionsDialogOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [repoToDelete, setRepoToDelete] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [dbBackups, setDbBackups] = useState([]);
  const [dbLoading, setDbLoading] = useState(false);
  const [tabValue, setTabValue] = useState(0);
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  
  const importInputRef = useRef(null);

  const fetchBackups = async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/backups`);
      setBackups(res.data);
    } catch (err) {
      console.error('Error fetching backups:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchDbBackups = async () => {
    setDbLoading(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/backups/db`);
      setDbBackups(res.data);
    } catch (err) {
      console.error('Error fetching DB backups:', err);
    } finally {
      setDbLoading(false);
    }
  };

  const toggleBackupSchedule = async (repo) => {
    const newStatus = !repo.backup.scheduledUpdates;
    try {
      await axios.patch(`${API_BASE_URL}/api/repos/${repo.id}/backup/schedule`, { enabled: newStatus });
      // Optimistic update or refresh
      fetchBackups();
    } catch (err) {
      console.error('Error toggling schedule:', err);
      alert('Failed to update schedule');
    }
  };

  useEffect(() => {
    fetchBackups();
    fetchDbBackups();
  }, []);

  const handleManageVersions = (repo) => {
    setSelectedRepo(repo);
    setVersionsDialogOpen(true);
  };

  const handleDownloadVersion = async (filename) => {
    if (!selectedRepo) return;
    try {
      const response = await axios.get(`${API_BASE_URL}/api/repos/${selectedRepo.id}/backup/${filename}`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
    } catch (err) {
      console.error('Error downloading backup:', err);
      alert('Failed to download backup');
    }
  };

  const handleDeleteVersion = async (filename) => {
    if (!selectedRepo) return;
    if (!confirm(`Delete backup version "${filename}"?`)) return;

    try {
      await axios.delete(`${API_BASE_URL}/api/repos/${selectedRepo.id}/backup/${filename}`);
      // Refresh the selected repo data
      const res = await axios.get(`${API_BASE_URL}/api/backups`);
      const updatedRepo = res.data.find(r => r.id === selectedRepo.id);
      setSelectedRepo(updatedRepo);
      setBackups(res.data);
    } catch (err) {
      console.error('Error deleting backup version:', err);
      alert('Failed to delete backup version');
    }
  };

  const handleDeleteBackup = async (deleteFiles) => {
    if (!repoToDelete) return;

    try {
      // Use resetRecord=true to remove it from the list. 
      // deleteFiles=true deletes files + remove record.
      // deleteFiles=false deletes record + keeps files.
      await axios.delete(`${API_BASE_URL}/api/repos/${repoToDelete.id}/backup?resetRecord=true&deleteFiles=${deleteFiles}`);
      setConfirmDeleteOpen(false);
      setRepoToDelete(null);
      fetchBackups(); // Refresh list
    } catch (err) {
      console.error('Error deleting backup:', err);
      alert('Failed to delete backup');
    }
  };

  const openDeleteConfirm = (repo) => {
    setRepoToDelete(repo);
    setConfirmDeleteOpen(true);
  };

  const handleCreateDbBackup = async () => {
    try {
      await axios.post(`${API_BASE_URL}/api/backups/db`);
      fetchDbBackups();
    } catch (err) {
      alert('Failed to create database backup');
    }
  };

  const handleRestoreDbBackup = (filename) => {
    showConfirm('This will replace your current lists and settings with this backup. Continue?', async () => {
      try {
        await axios.post(`${API_BASE_URL}/api/backups/db/${filename}/restore`);
        showMessage('Database restored successfully! The application will now reload.', 'Restored', 'info');
        setTimeout(() => window.location.reload(), 2000);
      } catch (err) {
        showMessage('Failed to restore database backup', 'Error', 'error');
      }
    });
  };

  const handleDownloadDbBackup = (filename) => {
    window.open(`${API_BASE_URL}/api/backups/db/${filename}/download`, '_blank');
  };

  const handleImportClick = () => {
    if (importInputRef.current) {
      importInputRef.current.click();
    }
  };

  const handleImportFile = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        showConfirm('This will overwrite all your current lists and tags. Continue?', async () => {
          try {
            await axios.post(`${API_BASE_URL}/api/import`, data);
            showMessage('Data imported successfully! The app will now reload.', 'Imported', 'info');
            setTimeout(() => window.location.reload(), 2000);
          } catch (err) {
            showMessage('Failed to import data.', 'Error', 'error');
          }
        });
      } catch (err) {
        showMessage('Invalid backup file.', 'Error', 'error');
      }
    };
    reader.readAsText(file);
    // Reset input
    event.target.value = '';
  };

  const getTotalStorage = () => {
    let total = 0;
    if (!Array.isArray(backups)) return '0.0';
    backups.forEach(repo => {
      repo.backup?.versions?.forEach(v => {
        total += v.size || 0;
      });
    });
    return (total / 1024 / 1024).toFixed(1); // MB
  };

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ mt: 4 }}>
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}>
          <CircularProgress />
        </Box>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }}>
      <Box sx={{ mb: 4 }}>
        <Typography variant="h4" gutterBottom sx={{ fontWeight: 700 }}>
          <BackupIcon sx={{ verticalAlign: 'middle', mr: 2, fontSize: 36, color: 'primary.main' }} />
          Data & Backups
        </Typography>
        <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
          Manage your repository backups. {backups.length} repositories backed up • {getTotalStorage()} MB total storage
        </Typography>
        
        <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
          <Tabs value={tabValue} onChange={(e, v) => setTabValue(v)} aria-label="backup tabs">
            <Tab label={`Repositories (${backups.length})`} />
            <Tab label={`System & Lists (${dbBackups.length})`} />
          </Tabs>
        </Box>
      </Box>

      {tabValue === 0 ? (
        // --- Repositories Tab ---
        <Box>
          <Box sx={{ mb: 3 }}>
            <TextField
              fullWidth
              placeholder="Search repository backups..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              InputProps={{
                startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment>,
                endAdornment: searchQuery && (
                  <InputAdornment position="end">
                    <IconButton size="small" onClick={() => setSearchQuery('')}>
                      <ClearIcon />
                    </IconButton>
                  </InputAdornment>
                ),
                sx: { borderRadius: '12px' }
              }}
            />
          </Box>

          {backups.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 8, textAlign: 'center', borderRadius: '16px', bgcolor: 'background.paper' }}>
              <BackupIcon sx={{ fontSize: 80, color: 'text.secondary', opacity: 0.3, mb: 2 }} />
              <Typography variant="h6" gutterBottom>No Repositories Backed Up</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                Enable backups on individual repositories from the Home page to see them here.
              </Typography>
            </Paper>
          ) : (
            <Box sx={{ display: 'grid', gap: 2 }}>
              {backups
                .filter(repo =>
                  repo.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                  (repo.description && repo.description.toLowerCase().includes(searchQuery.toLowerCase()))
                )
                .map(repo => (
                  <Card key={repo.id} variant="outlined">
                    <CardContent>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box sx={{ flex: 1 }}>
                          <Typography variant="h6" component="div" sx={{ fontWeight: 600 }}>
                            {repo.full_name}
                          </Typography>
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 2, display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                            {repo.description || 'No description'}
                          </Typography>
                          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                            <Chip
                              size="small"
                              label={repo.backup.status === 'success' ? 'Protected' : repo.backup.status}
                              color={repo.backup.status === 'success' ? 'success' : 'default'}
                              variant="outlined"
                              sx={{ fontWeight: 600 }}
                            />
                            {repo.backup.scheduledUpdates === false && (
                              <Chip
                                size="small"
                                label="Manual Only"
                                color="warning"
                                variant="outlined"
                                icon={<PauseCircleIcon style={{ fontSize: 16 }} />}
                              />
                            )}
                            <Typography variant="caption" color="text.secondary">
                              {repo.backup.versions?.length || 0} versions • {repo.backup.lastBackup ? `Updated ${formatTimeAgo(repo.backup.lastBackup)}` : 'Never'}
                            </Typography>
                          </Box>
                        </Box>
                        <Stack direction="row" spacing={1} sx={{ ml: 2 }}>
                          <Tooltip title={repo.backup.scheduledUpdates ? "Disable Auto-Backups" : "Enable Auto-Backups"}>
                            <IconButton
                              size="small"
                              onClick={() => toggleBackupSchedule(repo)}
                              color={repo.backup.scheduledUpdates ? 'success' : 'default'}
                            >
                              {repo.backup.scheduledUpdates ? <PlayArrowIcon /> : <PauseCircleIcon />}
                            </IconButton>
                          </Tooltip>
                          <Button
                            size="small"
                            variant="contained"
                            onClick={() => handleManageVersions(repo)}
                            sx={{ borderRadius: '8px' }}
                          >
                            Versions
                          </Button>
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => openDeleteConfirm(repo)}
                          >
                            <DeleteIcon />
                          </IconButton>
                        </Stack>
                      </Box>
                    </CardContent>
                  </Card>
                ))}
            </Box>
          )}
        </Box>
      ) : (
        // --- System & Lists Tab ---
        <Box>
          {/* Quick Actions Card */}
          <Card variant="outlined" sx={{ mb: 4, borderRadius: '16px', overflow: 'hidden' }}>
            <Box sx={{ p: 3, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'action.hover' }}>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>Data Operations</Typography>
              <Typography variant="body2" color="text.secondary">Export your data for safe-keeping or import it on another device.</Typography>
            </Box>
            <CardContent>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={4}>
                  <Button 
                    fullWidth 
                    variant="outlined" 
                    startIcon={<FileDownloadIcon />} 
                    component="a" 
                    href={`${API_BASE_URL}/api/export`} 
                    download="starwise_full_backup.json"
                    sx={{ py: 1.5, borderRadius: '12px' }}
                  >
                    Full Export (.json)
                  </Button>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <Button 
                    fullWidth 
                    variant="outlined" 
                    startIcon={<ShareIcon />} 
                    onClick={() => setIsExportDialogOpen(true)}
                    sx={{ py: 1.5, borderRadius: '12px' }}
                  >
                    Selective Export
                  </Button>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <Button 
                    fullWidth 
                    variant="contained" 
                    startIcon={<FileUploadIcon />} 
                    onClick={handleImportClick}
                    sx={{ py: 1.5, borderRadius: '12px' }}
                  >
                    Import Backup
                  </Button>
                  <input
                    type="file"
                    ref={importInputRef}
                    style={{ display: 'none' }}
                    accept=".json"
                    onChange={handleImportFile}
                  />
                </Grid>
              </Grid>
            </CardContent>
          </Card>

          {/* Backups List */}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>Database Snapshots</Typography>
            <Button variant="contained" startIcon={<AddIcon />} onClick={handleCreateDbBackup} size="small" sx={{ borderRadius: '8px' }}>
              Create Snapshot
            </Button>
          </Box>
          
          <Paper variant="outlined" sx={{ borderRadius: '16px', overflow: 'hidden' }}>
            {dbLoading ? (
              <Box sx={{ p: 8, textAlign: 'center' }}><CircularProgress size={32} /></Box>
            ) : dbBackups.length === 0 ? (
              <Box sx={{ p: 8, textAlign: 'center' }}>
                <HistoryIcon sx={{ fontSize: 64, color: 'text.secondary', opacity: 0.3, mb: 2 }} />
                <Typography variant="body1" color="text.secondary">No snapshots found.</Typography>
              </Box>
            ) : (
              <List disablePadding>
                {dbBackups.map((backup, index) => (
                  <React.Fragment key={backup.filename}>
                    <ListItem
                      sx={{ 
                        p: 2.5,
                        '&:hover': { bgcolor: 'action.hover' },
                        transition: 'background-color 0.2s'
                      }}
                      secondaryAction={
                        <Stack direction="row" spacing={1}>
                          <Tooltip title="Download File">
                            <IconButton size="small" onClick={() => handleDownloadDbBackup(backup.filename)}>
                              <FileDownloadIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Button 
                            size="small" 
                            variant="outlined" 
                            onClick={() => handleRestoreDbBackup(backup.filename)}
                            sx={{ borderRadius: '8px', px: 2 }}
                          >
                            Restore
                          </Button>
                          <IconButton size="small" color="error" onClick={() => handleDeleteDbBackup(backup.filename)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Stack>
                      }
                    >
                      <ListItemAvatar>
                        <Avatar sx={{ bgcolor: backup.isAuto ? 'primary.main' : 'secondary.main', opacity: 0.8 }}>
                          {backup.isAuto ? <AutoAwesomeIcon /> : <HistoryIcon />}
                        </Avatar>
                      </ListItemAvatar>
                      <ListItemText
                        primary={
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                              {new Date(backup.createdAt).toLocaleString()}
                            </Typography>
                            <Chip 
                              label={backup.isAuto ? "Auto" : "Manual"} 
                              size="small" 
                              variant="filled"
                              color={backup.isAuto ? "primary" : "secondary"}
                              sx={{ height: 20, fontSize: '0.65rem', fontWeight: 800 }}
                            />
                          </Box>
                        }
                        secondary={
                          <Typography variant="body2" color="text.secondary">
                            {backup.listCount} lists • {backup.repoCount} tagged repos • {(backup.size / 1024).toFixed(1)} KB
                          </Typography>
                        }
                      />
                    </ListItem>
                    {index < dbBackups.length - 1 && <Divider />}
                  </React.Fragment>
                ))}
              </List>
            )}
          </Paper>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 2, display: 'block', px: 1 }}>
            * Automated snapshots are taken daily. We keep only the last 3 auto-backups. Manual snapshots are never deleted automatically.
          </Typography>
        </Box>
      )}

      {/* Versions Dialog */}
      <Dialog open={versionsDialogOpen} onClose={() => setVersionsDialogOpen(false)} maxWidth="md" fullWidth sx={{ '& .MuiPaper-root': { borderRadius: '16px' } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>
          Backup Versions - {selectedRepo?.full_name}
        </DialogTitle>
        <DialogContent dividers>
          {selectedRepo?.backup?.versions?.length === 0 ? (
            <Typography color="text.secondary" sx={{ p: 4, textAlign: 'center' }}>No backup versions found.</Typography>
          ) : (
            <List>
              {selectedRepo?.backup?.versions?.map((version, index) => (
                <React.Fragment key={version.versionId}>
                  <ListItem
                    secondaryAction={
                      <Box sx={{ display: 'flex', gap: 1 }}>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<FileDownloadIcon />}
                          onClick={() => handleDownloadVersion(version.filename)}
                          sx={{ borderRadius: '8px' }}
                        >
                          Download
                        </Button>
                        <IconButton
                          edge="end"
                          color="error"
                          onClick={() => handleDeleteVersion(version.filename)}
                        >
                          <DeleteIcon />
                        </IconButton>
                      </Box>
                    }
                  >
                    <ListItemText
                      primary={version.filename}
                      secondary={`${version.fileSize} • Created ${formatTimeAgo(version.createdAt)}`}
                    />
                  </ListItem>
                  {index < selectedRepo.backup.versions.length - 1 && <Divider />}
                </React.Fragment>
              ))}
            </List>
          )}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setVersionsDialogOpen(false)} variant="outlined">Close</Button>
        </DialogActions>
      </Dialog>

      <SelectiveExportDialog
        open={isExportDialogOpen}
        onClose={() => setIsExportDialogOpen(false)}
        lists={lists}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={confirmDeleteOpen} onClose={() => setConfirmDeleteOpen(false)} sx={{ '& .MuiPaper-root': { borderRadius: '16px' } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>Delete Backup?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Do you want to delete the backup for "{repoToDelete?.full_name}"?
            <br /><br />
            You can remove the repository from this list but keep the files on your disk, or delete everything.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDeleteOpen(false)}>Cancel</Button>
          <Button onClick={() => handleDeleteBackup(false)} color="inherit">
            Remove & Keep Files
          </Button>
          <Button onClick={() => handleDeleteBackup(true)} color="error" variant="contained" autoFocus>
            Delete Everything
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}


// Compact repo card rendered inside chat answers (self-contained: the full
// RepoCard's interaction menus live in the pages and don't fit the drawer)
function ChatRepoCard({ repo, tagColors }) {
  return (
    <Card sx={{ mt: 1, bgcolor: 'action.hover' }} variant="outlined">
      <CardContent sx={{ py: 1, px: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Link href={repo.html_url} target="_blank" rel="noopener" variant="subtitle2" underline="hover">
          {repo.full_name}
        </Link>
        {repo.description && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            {repo.description}
          </Typography>
        )}
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
          {repo.language && <Chip size="small" label={repo.language} sx={{ height: 20, fontSize: '0.65rem' }} />}
          {(repo.aiTags || []).slice(0, 6).map(tag => (
            <Chip
              key={tag}
              size="small"
              label={tag}
              sx={{
                height: 20, fontSize: '0.65rem',
                ...(tagColors && tagColors[tag] ? { bgcolor: tagColors[tag], color: '#fff' } : {})
              }}
            />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

// AI chat drawer: conversational repository finder
function ChatDrawer({ tagColors, showMessage }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]); // {role, content, repos}
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const fetchConversations = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/chat/conversations`);
      setConversations(res.data || []);
    } catch (e) { /* non-fatal */ }
  };

  const handleOpen = () => {
    setOpen(true);
    fetchConversations();
  };

  const startNewChat = () => {
    setMessages([]);
    setConversationId(null);
    setError(null);
    setShowHistory(false);
  };

  const loadConversation = async (id) => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/chat/conversations/${id}`);
      setMessages((res.data.messages || []).map(m => ({ role: m.role, content: m.content, repos: m.repos || [] })));
      setConversationId(id);
      setShowHistory(false);
      setError(null);
    } catch (e) {
      showMessage?.('Could not load that conversation', 'Chat', 'error');
    }
  };

  const deleteConversation = async (id) => {
    try {
      await axios.delete(`${API_BASE_URL}/api/chat/conversations/${id}`);
      setConversations(prev => prev.filter(c => c.id !== id));
      if (conversationId === id) startNewChat();
    } catch (e) {
      showMessage?.('Could not delete that conversation', 'Chat', 'error');
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    setError(null);
    setMessages(prev => [...prev, { role: 'user', content: text, repos: [] }]);
    setLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/chat`, { message: text, conversationId });
      setMessages(prev => [...prev, { role: 'assistant', content: res.data.reply, repos: res.data.repos || [] }]);
      if (!conversationId) setConversationId(res.data.conversationId);
      fetchConversations();
    } catch (e) {
      setError(e.response?.data?.error || 'Chat failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const suggestions = [
    'Which repo was the voxel game engine I saved?',
    'Find the monitoring tool in my lists',
    'What is in my Tools list?'
  ];

  return (
    <>
      <Fab
        color="primary"
        onClick={handleOpen}
        sx={{ position: 'fixed', bottom: 24, right: 24, zIndex: 1200 }}
        aria-label="Open repository finder chat"
      >
        <ChatIcon />
      </Fab>
      <Drawer
        anchor="right"
        open={open}
        onClose={() => setOpen(false)}
        PaperProps={{ sx: { width: { xs: '100%', sm: 440 } } }}
      >
        {/* Header */}
        <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
          <ChatIcon fontSize="small" />
          <Typography variant="subtitle1" sx={{ flexGrow: 1, fontWeight: 600 }}>Repository Finder</Typography>
          <Tooltip title="History">
            <IconButton size="small" onClick={() => setShowHistory(v => !v)}>
              <HistoryIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="New chat">
            <IconButton size="small" onClick={startNewChat}>
              <AddIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <IconButton size="small" onClick={() => setOpen(false)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        {showHistory ? (
          /* Conversation history */
          <Box sx={{ flex: 1, overflowY: 'auto', p: 1 }}>
            {conversations.length === 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                No conversations yet.
              </Typography>
            )}
            <List dense>
              {conversations.map(conv => (
                <ListItem
                  key={conv.id}
                  secondaryAction={
                    <IconButton edge="end" size="small" onClick={() => deleteConversation(conv.id)}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  }
                  disablePadding
                >
                  <ListItemButton selected={conv.id === conversationId} onClick={() => loadConversation(conv.id)}>
                    <ListItemText
                      primary={conv.title}
                      secondary={`${conv.message_count} messages · ${new Date(conv.last_message_at || conv.created_at).toLocaleString()}`}
                      primaryTypographyProps={{ noWrap: true, variant: 'body2' }}
                      secondaryTypographyProps={{ noWrap: true, variant: 'caption' }}
                    />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          </Box>
        ) : (
          /* Conversation */
          <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
            {messages.length === 0 && !loading && (
              <Box sx={{ textAlign: 'center', mt: 4 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Ask me to find a repository in your collection - by topic,
                  language, tag, list, or any half-remembered detail.
                </Typography>
                <Stack spacing={1} alignItems="center">
                  {suggestions.map(s => (
                    <Chip key={s} label={s} variant="outlined" onClick={() => setInput(s)} sx={{ maxWidth: '100%' }} />
                  ))}
                </Stack>
              </Box>
            )}
            {messages.map((m, i) => (
              <Box key={i} sx={{ mb: 2, display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                <Paper
                  elevation={0}
                  sx={{
                    p: 1.5, maxWidth: '88%', borderRadius: 2,
                    bgcolor: m.role === 'user' ? 'primary.main' : 'action.hover',
                    color: m.role === 'user' ? 'primary.contrastText' : 'text.primary',
                    '& a': { color: m.role === 'user' ? 'inherit' : 'primary.main' }
                  }}
                >
                  {m.role === 'assistant'
                    ? <ReactMarkdown>{m.content}</ReactMarkdown>
                    : <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{m.content}</Typography>}
                  {(m.repos || []).map(repo => (
                    <ChatRepoCard key={repo.id} repo={repo} tagColors={tagColors} />
                  ))}
                </Paper>
              </Box>
            ))}
            {loading && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
                <CircularProgress size={16} />
                <Typography variant="caption">Searching your collection…</Typography>
              </Box>
            )}
            {error && (
              <Alert severity="error" sx={{ mt: 1 }} onClose={() => setError(null)}>{error}</Alert>
            )}
            <div ref={bottomRef} />
          </Box>
        )}

        {/* Input */}
        {!showHistory && (
          <Box sx={{ p: 2, borderTop: '1px solid', borderColor: 'divider', display: 'flex', gap: 1 }}>
            <TextField
              fullWidth
              size="small"
              multiline
              maxRows={4}
              placeholder="Which repo was that…?"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <IconButton color="primary" onClick={send} disabled={loading || !input.trim()}>
              <SendIcon />
            </IconButton>
          </Box>
        )}
      </Drawer>
    </>
  );
}

function SettingsDialog({ open, onClose, currentProvider: initialProvider, onProviderChange, onAccentColorChange, onTagColorsChange, showMessage, showConfirm }) {
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedProvider, setSelectedProvider] = useState(initialProvider);
  const [availableModels, setAvailableModels] = useState([]);
  // Per-provider selections: defaults merged with whatever the user saved.
  // null/undefined means "use the provider default" (always the case for
  // opencode until the user picks a model explicitly).
  const [selectedModels, setSelectedModels] = useState({});
  const [providerDefaults, setProviderDefaults] = useState({});
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelError, setModelError] = useState(null);
  const [enableRateLimitRetry, setEnableRateLimitRetry] = useState(true);
  const [autoUnstarEnabled, setAutoUnstarEnabled] = useState(false);
  const [autoUnstarYears, setAutoUnstarYears] = useState(5);
  const [accentColor, setAccentColor] = useState('#58a6ff');
  const [tagColors, setTagColors] = useState({});
  const [allTags, setAllTags] = useState([]);
  const [tagSearch, setTagSearch] = useState('');

  // Tag Colors list: rendered only while searching (the full vocabulary is
  // thousands of rows) and capped so typing stays instant
  const visibleTags = useMemo(() => {
    const q = tagSearch.trim().toLowerCase();
    if (!q) return [];
    return allTags.filter(t => t.toLowerCase().includes(q)).slice(0, 50);
  }, [allTags, tagSearch]);

  // Derived: the current provider's model, from the per-provider map
  const selectedModel = selectedModels[selectedProvider] ?? '';
  const providerMeta = (providers || []).find(p => p.name === selectedProvider);

  useEffect(() => {
    if (open) {
      fetchProviders();
    }
  }, [open]);

  useEffect(() => {
    if (selectedProvider) {
      fetchModelsForProvider(selectedProvider);
    }
  }, [selectedProvider]);

  const fetchProviders = async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/ai/providers`);
      // Handle both old array format and new object format
      if (Array.isArray(res.data)) {
        setProviders(res.data);
      } else {
        setProviders(res.data.providers || []);
        setSelectedProvider(res.data.currentProvider);
        setProviderDefaults(res.data.defaults || {});
        // Merge provider defaults with the user's saved per-provider choices
        setSelectedModels({ ...(res.data.defaults || {}), ...(res.data.currentModels || {}) });
        if (typeof res.data.enableRateLimitRetry === 'boolean') {
          setEnableRateLimitRetry(res.data.enableRateLimitRetry);
        }
        if (typeof res.data.autoUnstarEnabled === 'boolean') {
          setAutoUnstarEnabled(res.data.autoUnstarEnabled);
        }
        if (res.data.autoUnstarYears) {
          setAutoUnstarYears(res.data.autoUnstarYears);
        }
        if (res.data.accentColor) {
          setAccentColor(res.data.accentColor);
          onAccentColorChange?.(res.data.accentColor);
        }
        if (res.data.tagColors) {
          setTagColors(res.data.tagColors);
          onTagColorsChange?.(res.data.tagColors);
        }
        
        // Tags load in the background - only the Tag Colors search needs
        // them, and they must never block the dialog from opening
        axios.get(`${API_BASE_URL}/api/tags`)
          .then(res => setAllTags(res.data))
          .catch(() => {});
      }
    } catch (error) {
      console.error('Failed to fetch providers', error);
      // Fallback
      setProviders([
        { name: 'gemini', kind: 'api', displayName: 'Google Gemini', description: 'Fast and accurate tagging with Gemini 2.5 Flash' },
        { name: 'openai', kind: 'api', displayName: 'OpenAI GPT-4', description: 'Advanced reasoning with GPT-4' },
        { name: 'anthropic', kind: 'api', displayName: 'Anthropic Claude', description: 'Strong technical analysis with Claude' },
        { name: 'openrouter', kind: 'api', displayName: 'OpenRouter', description: 'Access various models via OpenRouter' },
        { name: 'nvidia', kind: 'api', displayName: 'NVIDIA Build API', description: 'Llama, Mistral & more via NVIDIA hosted inference' },
        { name: 'deepseek', kind: 'api', displayName: 'DeepSeek', description: 'DeepSeek V4 Flash / Pro via the official API' },
        { name: 'xiaomi', kind: 'api', displayName: 'Xiaomi MiMo', description: "MiMo V2.6 models via Xiaomi's MiMo API" },
        { name: 'lmstudio', kind: 'local', displayName: 'LM Studio', description: "Local models via LM Studio's OpenAI-compatible server" },
        { name: 'opencode', kind: 'cli', displayName: 'OpenCode (CLI)', description: 'Uses your installed opencode CLI - no API key needed' }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const modelsRequestRef = useRef(0);

  const fetchModelsForProvider = async (provider) => {
    const requestId = ++modelsRequestRef.current;
    const isCurrent = () => modelsRequestRef.current === requestId;
    const meta = (providers || []).find(p => p.name === provider);
    setAvailableModels([]);
    // Providers we know cannot list models right now: show a hint instead
    // of firing a request we know will fail.
    if (meta && meta.kind === 'api' && !meta.configured) {
      setModelError(`${meta.displayName} is not configured. Add its API key to backend/.env and restart the server.`);
      setLoadingModels(false);
      return;
    }
    if (meta && meta.kind === 'cli' && !meta.configured) {
      setModelError('opencode CLI not found. Install it with: npm install -g opencode-ai');
      setLoadingModels(false);
      return;
    }
    if (meta && meta.kind === 'local' && !meta.configured) {
      setModelError('LM Studio server not reachable. Start the local server in LM Studio (Developer → Serve) or set LMSTUDIO_BASE_URL in backend/.env.');
      setLoadingModels(false);
      return;
    }
    setLoadingModels(true);
    setModelError(null);
    try {
      // Always fetch fresh: users add providers to their opencode or API
      // accounts outside StarWise and expect the picker to reflect it.
      const res = await axios.get(`${API_BASE_URL}/api/ai/models`, { params: { provider, refresh: 1 } });
      if (!isCurrent()) return; // a newer provider switch superseded this call
      setAvailableModels(res.data.models || []);
    } catch (error) {
      if (!isCurrent()) return;
      console.error(`Failed to fetch models for ${provider}`, error);
      setModelError(error.response?.data?.error || 'Failed to load models.');
    } finally {
      if (isCurrent()) setLoadingModels(false);
    }
  };

  const handleSave = async () => {
    try {
      await axios.post(`${API_BASE_URL}/api/ai/provider`, {
        provider: selectedProvider,
        model: selectedModel || null,
        models: selectedModels,
        enableRateLimitRetry,
        autoUnstarEnabled,
        autoUnstarYears,
        accentColor,
        tagColors
      });
      onProviderChange(selectedProvider);
      onAccentColorChange?.(accentColor);
      onTagColorsChange?.(tagColors);
      onClose();
    } catch (error) {
      console.error('Failed to set provider', error);
      alert('Failed to set AI provider');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Settings</DialogTitle>
      <DialogContent>
        <Typography variant="h6" sx={{ mb: 2 }}>AI Provider</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Choose the AI provider for repository tagging.
        </Typography>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
            <CircularProgress />
          </Box>
        ) : (
          <Box>
            <Select
              fullWidth
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(e.target.value)}
              sx={{ mb: 2 }}
            >
              {(providers || []).map(provider => (
                <MenuItem key={provider.name} value={provider.name}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <Box>
                      <Typography variant="subtitle2">{provider.displayName}</Typography>
                      <Typography variant="caption" color="text.secondary">{provider.description}</Typography>
                    </Box>
                    <Chip
                      label={provider.kind === 'cli'
                        ? (provider.configured ? 'Installed' : 'Not installed')
                        : provider.kind === 'local'
                          ? (provider.configured ? 'Running' : 'Not running')
                          : (provider.configured ? 'Configured' : 'Key Required')}
                      size="small"
                      color={provider.configured ? 'success' : 'default'}
                      variant={provider.configured ? 'filled' : 'outlined'}
                      sx={{ ml: 2, fontSize: '0.65rem', height: 20, flexShrink: 0 }}
                    />
                  </Box>
                </MenuItem>
              ))}
            </Select>

            {/* Model picker - identical for every provider; the list comes
                straight from the provider (no manual entry) */}
            <Box sx={{ mt: 2, p: 2, bgcolor: 'background.default', borderRadius: 1 }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                {providerMeta?.displayName || 'Model'}
              </Typography>
              {loadingModels ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <CircularProgress size={20} />
                  <Typography variant="caption" color="text.secondary">Loading models…</Typography>
                </Box>
              ) : modelError ? (
                <Typography color="error" variant="caption">{modelError}</Typography>
              ) : availableModels.length === 0 ? (
                <Typography variant="caption" color="text.secondary">
                  No models available for this provider.
                </Typography>
              ) : (
                <Autocomplete
                  fullWidth
                  size="small"
                  options={availableModels}
                  getOptionLabel={(option) => option.name || option.id}
                  value={availableModels.find(m => m.id === selectedModel) || null}
                  onChange={(event, newValue) => {
                    setSelectedModels(prev => ({
                      ...prev,
                      [selectedProvider]: newValue ? newValue.id : null
                    }));
                  }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      placeholder="Search models..."
                      helperText={selectedModel
                        ? `Selected ID: ${selectedModel}`
                        : selectedProvider === 'opencode'
                          ? 'Empty = use your opencode default model'
                          : selectedProvider === 'lmstudio'
                            ? 'Empty = auto-pick an instruct model from LM Studio'
                            : `Empty = provider default (${providerDefaults[selectedProvider] || 'unset'})`}
                    />
                  )}
                  renderOption={(props, option) => {
                    const { key, ...otherProps } = props;
                    return (
                      <li key={key} {...otherProps}>
                        <Box sx={{ width: '100%' }}>
                          <Typography variant="body2">{option.name}</Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.7rem' }}>
                            {option.id}
                          </Typography>
                        </Box>
                      </li>
                    );
                  }}
                />
              )}
            </Box>
            {/* Accent Color Setting */}
            <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Appearance</Typography>
              <Typography variant="body2" sx={{ mb: 1.5 }}>Accent Color</Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap">
                {['#58a6ff', '#238636', '#f85149', '#a371f7', '#d29922', '#db61a2'].map(color => (
                  <Box
                    key={color}
                    onClick={() => setAccentColor(color)}
                    sx={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      bgcolor: color,
                      cursor: 'pointer',
                      border: accentColor === color ? '3px solid white' : '1px solid rgba(255,255,255,0.2)',
                      boxShadow: accentColor === color ? '0 0 8px rgba(0,0,0,0.5)' : 'none',
                      transition: 'all 0.2s',
                      '&:hover': { transform: 'scale(1.1)' }
                    }}
                  />
                ))}
                <TextField
                  size="small"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  placeholder="#58a6ff"
                  sx={{ width: 120, ml: 2 }}
                  inputProps={{ style: { padding: '4px 8px' } }}
                />
              </Stack>
            </Box>

            {/* Tag Colors Setting */}
            <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Tag Colors</Typography>
              <Typography variant="body2" sx={{ mb: 1.5 }}>Assign colors to your most used tags.</Typography>
              <TextField
                size="small"
                fullWidth
                placeholder="Search tags..."
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
                sx={{ mb: 2 }}
                InputProps={{
                  startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
                  endAdornment: tagSearch && (
                    <InputAdornment position="end">
                      <IconButton size="small" onClick={() => setTagSearch('')}>
                        <ClearIcon fontSize="small" />
                      </IconButton>
                    </InputAdornment>
                  )
                }}
              />
              <Box sx={{ maxHeight: 250, overflowY: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1 }}>
                {!tagSearch.trim() ? (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 1 }}>
                    Start typing to search your {allTags.length} tags — color changes apply instantly.
                  </Typography>
                ) : visibleTags.length === 0 ? (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 1 }}>
                    No matching tags.
                  </Typography>
                ) : (
                <Grid container spacing={1}>
                  {visibleTags.map(tag => (
                    <Grid item xs={12} sm={6} key={tag}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 0.5, bgcolor: 'action.hover', borderRadius: 1 }}>
                        <Typography variant="caption" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', mr: 1 }}>{tag}</Typography>
                        <Stack direction="row" spacing={0.5}>
                          {[null, '#58a6ff', '#238636', '#f85149', '#a371f7', '#d29922'].map(color => (
                            <Box
                              key={String(color)}
                              onClick={() => setTagColors(prev => ({ ...prev, [tag]: color }))}
                              sx={{
                                width: 16,
                                height: 16,
                                borderRadius: '50%',
                                bgcolor: color || 'transparent',
                                border: '1px solid rgba(255,255,255,0.2)',
                                cursor: 'pointer',
                                boxShadow: tagColors[tag] === color ? '0 0 0 1px white' : 'none',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              {!color && <BlockIcon sx={{ fontSize: 10, color: 'text.secondary' }} />}
                            </Box>
                          ))}
                        </Stack>
                      </Box>
                    </Grid>
                  ))}
                </Grid>
                )}
                {tagSearch.trim() && visibleTags.length === 50 && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 1 }}>
                    Showing first 50 matches — refine your search to see others.
                  </Typography>
                )}
              </Box>
            </Box>

            {/* Rate Limit Retry Setting */}
            <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>AI Rate Limits</Typography>
              <FormControlLabel
                control={
                  <Switch
                    checked={enableRateLimitRetry}
                    onChange={(e) => setEnableRateLimitRetry(e.target.checked)}
                  />
                }
                label="Auto-retry on AI rate limits"
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6 }}>
                When enabled, the app will wait and retry when AI providers hit rate limits.
              </Typography>
            </Box>

            {/* Auto-Unstar Settings */}
            <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Star Cleanup (Automatic)</Typography>
              <FormControlLabel
                control={
                  <Switch
                    checked={autoUnstarEnabled}
                    onChange={(e) => setAutoUnstarEnabled(e.target.checked)}
                  />
                }
                label="Enable inactive star cleanup"
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6, mb: 2 }}>
                Automatically identify repositories that haven't been updated in years.
              </Typography>

              {autoUnstarEnabled && (
                <Box sx={{ ml: 6 }}>
                  <Stack direction="row" spacing={2} alignItems="center">
                    <Typography variant="body2">Unstar if inactive for:</Typography>
                    <Select
                      size="small"
                      value={autoUnstarYears}
                      onChange={(e) => setAutoUnstarYears(e.target.value)}
                      sx={{ width: 120 }}
                    >
                      {[1, 2, 3, 5, 10].map(y => (
                        <MenuItem key={y} value={y}>{y} {y === 1 ? 'year' : 'years'}</MenuItem>
                      ))}
                    </Select>
                  </Stack>
                </Box>
              )}
            </Box>

            <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
              <Button 
                variant="outlined" 
                color="warning" 
                fullWidth
                onClick={() => {
                  showConfirm(`Are you sure you want to scan and unstar repositories inactive for ${autoUnstarYears} years?`, async () => {
                    try {
                      const res = await axios.post(`${API_BASE_URL}/api/cleanup-inactive`, { years: autoUnstarYears });
                      showMessage(`Successfully unstarred ${res.data.success.length} repositories. ${res.data.failed.length} failed.`, 'Cleanup Complete');
                    } catch (e) {
                      showMessage('Cleanup failed', 'Error', 'error');
                    }
                  });
                }}
              >
                Run Cleanup Now
              </Button>
            </Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button onClick={handleSave} variant="contained" color="primary">Save</Button>
      </DialogActions>
    </Dialog>
  );
}

function UnstarHistoryPage({ showMessage, showConfirm }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reStarring, setReStarring] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [tabValue, setTabValue] = useState('manual');
  const [updatedRepos, setUpdatedRepos] = useState([]);
  
  // Bulk delete state
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedRepos, setSelectedRepos] = useState([]);

  // Popover state
  const [anchorEl, setAnchorEl] = useState(null);

  const fetchHistory = useCallback((pageNum = 1, type = tabValue) => {
    setLoading(true);
    axios.get(`${API_BASE_URL}/api/unstar-history?checkUpdates=true&page=${pageNum}&type=${type}`)
      .then(res => {
        setHistory(res.data.items);
        setTotalPages(res.data.totalPages);
        setTotal(res.data.total);
        setPage(res.data.page);
        setUpdatedRepos(res.data.updatedRepos || []);
      })
      .catch(err => console.error('Failed to fetch unstar history', err))
      .finally(() => setLoading(false));
  }, [tabValue]);

  useEffect(() => {
    fetchHistory(1, tabValue);
  }, [tabValue, fetchHistory]);

  const handlePageChange = (_, value) => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    fetchHistory(value, tabValue);
  };

  const handleTabChange = (event, newValue) => {
    setTabValue(newValue);
    setBulkMode(false);
    setSelectedRepos([]);
  };

  const handleReStar = async (fullName) => {
    setReStarring(fullName);
    try {
      const [owner, repo] = fullName.split('/');
      await axios.post(`${API_BASE_URL}/api/repos/${owner}/${repo}/star`);
      fetchHistory(page, tabValue);
    } catch (e) {
      showMessage('Failed to star repository again', 'Error', 'error');
    } finally {
      setReStarring(null);
    }
  };

  const handleDeleteItem = (fullName) => {
    showConfirm(`Are you sure you want to delete "${fullName}" from history?`, async () => {
      try {
        const [owner, repo] = fullName.split('/');
        await axios.delete(`${API_BASE_URL}/api/unstar-history/${owner}/${repo}`);
        fetchHistory(page, tabValue);
        showMessage(`Deleted ${fullName} from history`, 'Success', 'success');
      } catch (e) {
        showMessage('Failed to delete repository from history', 'Error', 'error');
      }
    }, 'Delete from History');
  };

  const handleBulkDelete = async (action) => {
    try {
      await axios.post(`${API_BASE_URL}/api/unstar-history/bulk-delete`, {
        type: tabValue,
        action,
        selectedRepos
      });
      setBulkMode(false);
      setSelectedRepos([]);
      fetchHistory(1, tabValue);
      showMessage(action === 'delete_all' ? `Cleared all ${tabValue} history` : `Deleted selected items`, 'Success', 'success');
    } catch (e) {
      showMessage('Failed to perform bulk delete', 'Error', 'error');
    }
  };

  const handleSelectToggle = (fullName) => {
    setSelectedRepos(prev => 
      prev.includes(fullName) ? prev.filter(r => r !== fullName) : [...prev, fullName]
    );
  };

  const handleSelectAll = (event) => {
    if (event.target.checked) {
      setSelectedRepos(history.map(h => h.full_name));
    } else {
      setSelectedRepos([]);
    }
  };

  const openNotifications = (event) => {
    setAnchorEl(event.currentTarget);
  };

  const closeNotifications = () => {
    setAnchorEl(null);
  };

  const notificationCount = updatedRepos.length;

  return (
    <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="h4" sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <HistoryIcon fontSize="large" />
          Unstar History
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Tooltip title="Recently Updated Repositories">
            <IconButton onClick={openNotifications}>
              <Badge badgeContent={notificationCount} color="error">
                <NotificationsIcon />
              </Badge>
            </IconButton>
          </Tooltip>
          {total > 0 && (
            <Typography variant="body2" color="text.secondary">
              {total} total entr{total === 1 ? 'y' : 'ies'}
            </Typography>
          )}
        </Box>
      </Box>

      <Tabs value={tabValue} onChange={handleTabChange} sx={{ mb: 3 }}>
        <Tab label="Manual Unstar" value="manual" />
        <Tab label="Automatic Unstar" value="auto" />
      </Tabs>

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={closeNotifications}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Box sx={{ p: 2, minWidth: 350, maxHeight: 400, overflow: 'auto' }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            Recently Updated Repositories
          </Typography>
          {updatedRepos.length === 0 ? (
            <Typography variant="body2" color="text.secondary">No updates found.</Typography>
          ) : (
            <List>
              {updatedRepos.map(repo => (
                <ListItem key={repo.full_name} disablePadding sx={{ mb: 1 }}>
                  <Box sx={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Box>
                      <Link href={`https://github.com/${repo.full_name}`} target="_blank" variant="body2">
                        {repo.full_name}
                      </Link>
                      <Typography variant="caption" display="block" color="success.main">
                        Updated {new Date(repo.current_gh.updated_at).toLocaleDateString()}
                      </Typography>
                    </Box>
                    <Button size="small" variant="outlined" onClick={() => handleReStar(repo.full_name)} disabled={reStarring === repo.full_name}>
                      Star Again
                    </Button>
                  </Box>
                </ListItem>
              ))}
            </List>
          )}
        </Box>
      </Popover>

      {tabValue === 'auto' && history.length > 0 && !loading && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
          <Tooltip title="Bulk Delete Mode">
            <IconButton onClick={() => { setBulkMode(!bulkMode); setSelectedRepos([]); }} color={bulkMode ? "error" : "default"}>
              <DeleteSweepIcon />
            </IconButton>
          </Tooltip>
        </Box>
      )}

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}><CircularProgress /></Box>
      ) : history.length === 0 ? (
        <Paper sx={{ p: 4, textAlign: 'center' }}>
          <Typography color="text.secondary">No {tabValue} unstar history found.</Typography>
        </Paper>
      ) : (
        <>
          {bulkMode && (
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2, gap: 2, p: 2, bgcolor: 'background.paper', borderRadius: 1 }}>
              <Checkbox 
                checked={selectedRepos.length === history.length && history.length > 0} 
                indeterminate={selectedRepos.length > 0 && selectedRepos.length < history.length}
                onChange={handleSelectAll} 
              />
              <Typography>{selectedRepos.length} selected</Typography>
              <Button color="error" variant="contained" disabled={selectedRepos.length === 0} onClick={() => showConfirm(`Delete ${selectedRepos.length} selected item${selectedRepos.length === 1 ? '' : 's'} from history?`, () => handleBulkDelete('delete_selected'), 'Delete Selected')}>
                Delete Selected
              </Button>
              <Button color="error" variant="outlined" onClick={() => showConfirm(`Delete ALL ${tabValue === 'auto' ? 'automatic' : 'manual'} unstar history? This cannot be undone.`, () => handleBulkDelete('delete_all'), 'Delete All')}>
                Delete All {tabValue === 'auto' ? 'Automatic' : 'Manual'}
              </Button>
            </Box>
          )}
          
          <Stack spacing={2}>
            {history.map((item, index) => (
              <Paper key={item.full_name} sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {bulkMode && (
                  <Checkbox 
                    checked={selectedRepos.includes(item.full_name)} 
                    onChange={() => handleSelectToggle(item.full_name)} 
                    sx={{ mr: 2 }}
                  />
                )}
                <Box sx={{ flexGrow: 1 }}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <Typography variant="h6" component="a" href={`https://github.com/${item.full_name}`} target="_blank" sx={{ textDecoration: 'none', color: 'primary.main' }}>
                      {item.full_name}
                    </Typography>
                    {item.current_gh?.has_updates && (
                      <Chip label="Updated since unstar" size="small" color="success" variant="filled" sx={{ height: 20, fontSize: '0.65rem' }} />
                    )}
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {item.details?.description}
                  </Typography>
                  <Box sx={{ mt: 1, display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      Unstarred: {item.unstarred_at || item.unstarredAt ? new Date(item.unstarred_at || item.unstarredAt).toLocaleDateString() : 'Unknown'}
                    </Typography>
                    {(item.details?.last_gh_update || item.current_gh?.updated_at) && (
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        • Last pushed: {new Date(item.details?.last_gh_update || item.current_gh.updated_at).toLocaleDateString()}
                      </Typography>
                    )}
                  </Box>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, ml: 2 }}>
                  <Tooltip title="Delete from history">
                    <IconButton color="error" onClick={() => handleDeleteItem(item.full_name)}>
                      <DeleteIcon />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Star this repository again">
                    <IconButton 
                      color="primary"
                      disabled={reStarring === item.full_name}
                      onClick={() => handleReStar(item.full_name)}
                      sx={{ border: '1px solid', borderColor: 'primary.main', '&:hover': { backgroundColor: 'primary.main', color: 'white' } }}
                    >
                      {reStarring === item.full_name ? <CircularProgress size={20} color="inherit" /> : <StarIcon />}
                    </IconButton>
                  </Tooltip>
                </Box>
              </Paper>
            ))}
          </Stack>

          {totalPages > 1 && (
            <Stack spacing={2} sx={{ mt: 4, alignItems: 'center' }}>
              <Pagination count={totalPages} page={page} onChange={handlePageChange} color="primary" showFirstButton showLastButton />
              <Typography variant="caption" color="text.secondary">
                Page {page} of {totalPages} · {total} total entries
              </Typography>
            </Stack>
          )}
        </>
      )}
    </Container>
  );
}

// --- Discuss & feedback dialog ---------------------------------------------
// Users can report bugs and suggest features straight from the app. GitHub
// Issues is the public tracker (the repo has Issues on, Discussions off); the
// issue forms live in .github/ISSUE_TEMPLATE/ so new issues arrive structured.
const STARWISE_REPO_URL = 'https://github.com/hamzamix/StarWise';

function DiscussDialog({ open, onClose, appVersion }) {
  const [copied, setCopied] = useState(false);

  const copyDiagnostics = async () => {
    const info = [
      `StarWise v${appVersion || 'unknown'}`,
      `URL: ${window.location.origin}`,
      `User agent: ${navigator.userAgent}`,
    ].join('\n');
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(info);
      } else {
        // LAN installs are plain HTTP, where navigator.clipboard does not exist
        const ta = document.createElement('textarea');
        ta.value = info;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setCopied(false);
    }
  };

  const options = [
    {
      icon: <BugReportOutlinedIcon color="error" />,
      title: 'Report a bug',
      description: 'Something is broken or not behaving as expected.',
      href: `${STARWISE_REPO_URL}/issues/new?template=bug_report.yml`,
    },
    {
      icon: <LightbulbOutlinedIcon color="warning" />,
      title: 'Suggest a feature',
      description: 'Have an idea that would make StarWise better? Describe it.',
      href: `${STARWISE_REPO_URL}/issues/new?template=feature_request.yml`,
    },
    {
      icon: <GitHubIcon />,
      title: 'Browse issues',
      description: 'See what others reported or requested — and add your vote.',
      href: `${STARWISE_REPO_URL}/issues`,
    },
  ];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <ForumOutlinedIcon color="primary" />
        Discuss StarWise
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          StarWise is shaped by its users. Found a bug, missing an integration, or have an idea
          that would make it better? Tell us on GitHub — every report and request is read.
        </Typography>
        <Stack spacing={1.5}>
          {options.map((option) => (
            <Paper
              key={option.title}
              variant="outlined"
              component="a"
              href={option.href}
              target="_blank"
              rel="noopener noreferrer"
              sx={{
                p: 1.5,
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                textDecoration: 'none',
                color: 'inherit',
                transition: 'border-color 120ms ease, background-color 120ms ease',
                '&:hover': { borderColor: 'primary.main', backgroundColor: 'action.hover' },
              }}
            >
              {option.icon}
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>{option.title}</Typography>
                <Typography variant="body2" color="text.secondary">{option.description}</Typography>
              </Box>
              <OpenInNewIcon fontSize="small" sx={{ color: 'text.secondary' }} />
            </Paper>
          ))}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
          Opens github.com/hamzamix/StarWise in a new tab. Please don't paste API keys or tokens into an issue.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between', px: 3 }}>
        <Button size="small" startIcon={<ContentCopyIcon />} onClick={copyDiagnostics}>
          {copied ? 'Copied!' : 'Copy diagnostics'}
        </Button>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

// --- Main App Logic ---

function App({ toggleTheme, mode, accentColor, setAccentColor, tagColors, setTagColors }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingText, setLoadingText] = useState('Checking login status...');
  const [page, setPage] = useState('home'); // 'home', 'lists', 'backups', 'analytics', 'unstar-history'
  const [dataVersion, setDataVersion] = useState(0);
  const [userMenuAnchor, setUserMenuAnchor] = useState(null);

  const [lists, setLists] = useState([]);


  // Version management state - use injected version from build time
  const [currentVersion] = useState(typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.9.0');
  const [hasUpdate, setHasUpdate] = useState(false);
  const [latestVersion, setLatestVersion] = useState(null);

  const [taggingStatus, setTaggingStatus] = useState({
    status: 'idle', // 'idle', 'running', 'paused', 'paused_rate_limit', 'complete', 'error'
    progress: 0,
    total: 0,
    message: '',
    lastError: null
  });

  // State for tracking if "recently-active" sort is being used
  const [isActiveSort, setIsActiveSort] = useState(false);

  // State for tracking sync status (simplified)
  const [syncStatus, setSyncStatus] = useState({
    isSyncing: false
  });

  // Settings state
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [discussDialogOpen, setDiscussDialogOpen] = useState(false);
  const [currentProvider, setCurrentProvider] = useState('gemini');
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [showSyncTimestamp, setShowSyncTimestamp] = useState(false);

  // Effect to handle background sync trigger
  useEffect(() => {
    const handleBackgroundSync = async () => {
      if (syncStatus.isSyncing) return; // Prevent multiple simultaneous syncs

      setSyncStatus({ isSyncing: true });

      try {
        const res = await axios.get(`${API_BASE_URL}/api/fetch-stars`);
        const { newRepos = 0 } = res.data;
        setDataVersion(v => v + 1);
        // Refresh lastSyncedAt after sync
        fetchSettings();
      } catch (e) {
        console.error(e);
        alert('Failed to sync with GitHub.');
      } finally {
        // Small delay before hiding the sync indicator
        setTimeout(() => {
          setSyncStatus({ isSyncing: false });
        }, 1000);
      }
    };

    window.addEventListener('triggerBackgroundSync', handleBackgroundSync);

    return () => {
      window.removeEventListener('triggerBackgroundSync', handleBackgroundSync);
    };
  }, [syncStatus.isSyncing]);

  // Cycle between "Sync" text and "Last Synced" timestamp
  useEffect(() => {
    if (!lastSyncedAt || syncStatus.isSyncing) {
      setShowSyncTimestamp(false);
      return;
    }

    const interval = setInterval(() => {
      setShowSyncTimestamp(prev => !prev);
    }, 5000); // Change every 5 seconds

    return () => clearInterval(interval);
  }, [lastSyncedAt, syncStatus.isSyncing]);

  const [dialog, setDialog] = useState({ open: false, title: '', message: '', type: 'info', onConfirm: null });

  const showMessage = (message, title = 'Notification', type = 'info') => {
    setDialog({ open: true, title, message, type, onConfirm: null });
  };

  const showConfirm = (message, onConfirm, title = 'Confirm Action') => {
    setDialog({ open: true, title, message, type: 'confirm', onConfirm });
  };

  const handleDialogConfirm = () => {
    if (dialog.onConfirm) dialog.onConfirm();
    setDialog(prev => ({ ...prev, open: false }));
  };

  const handleDialogCancel = () => {
    setDialog(prev => ({ ...prev, open: false }));
  };

  const fetchSettings = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/ai/providers`);
      setLastSyncedAt(res.data.lastSyncedAt);
      setCurrentProvider(res.data.currentProvider);
      if (res.data.accentColor) setAccentColor(res.data.accentColor);
      if (res.data.tagColors) setTagColors(res.data.tagColors);
    } catch (error) {
      console.error('Failed to fetch settings', error);
    }
  };

  useEffect(() => {
    if (user) {
      axios.get(`${API_BASE_URL}/api/lists`).then(res => setLists(res.data));
      fetchSettings();
    }
  }, [user, dataVersion]);

  // Simplified sync - no complex polling needed

  // Check for updates on app load
  useEffect(() => {
    const checkForUpdates = async () => {
      try {
        // Check for latest releases from the StarWise repository
        const response = await fetch('https://api.github.com/repos/hamzamix/StarWise/releases/latest');
        if (response.ok) {
          const release = await response.json();
          const rawTag = typeof release.tag_name === 'string' ? release.tag_name : '';
          const latestVer = rawTag.replace(/^v/i, '').trim();
          setLatestVersion(latestVer);

          // Normalize to x.y.z and compare numerically
          const normalize = (v) => {
            const base = (v || '').split(/[+-]/)[0];
            const parts = base.split('.').map(p => p.trim()).filter(Boolean);
            while (parts.length < 3) parts.push('0');
            return parts.slice(0, 3).map(n => String(parseInt(n || '0', 10))).join('.');
          };
          const cmp = (a, b) => {
            const pa = normalize(a).split('.').map(n => parseInt(n, 10));
            const pb = normalize(b).split('.').map(n => parseInt(n, 10));
            for (let i = 0; i < 3; i++) {
              if (pa[i] > pb[i]) return 1;
              if (pa[i] < pb[i]) return -1;
            }
            return 0;
          };

          setHasUpdate(cmp(latestVer, currentVersion) === 1);
        } else {
          // On API errors, do not show update indicator
          setHasUpdate(false);
        }
      } catch (error) {
        console.log('Could not check for updates:', error);
      }
    };

    checkForUpdates();
  }, [currentVersion]);

  // Polling for AI tag generation status
  useEffect(() => {
    const interval = setInterval(async () => {
      // Only poll if we're logged in and a job might be active
      if (user && (taggingStatus.status === 'running' || taggingStatus.status === 'paused' || taggingStatus.status === 'paused_rate_limit')) {
        try {
          const res = await axios.get(`${API_BASE_URL}/api/ai/tags/status`);
          const newStatus = res.data;

          // If progress was made, increment dataVersion to trigger re-fetches in child components
          if (newStatus.progress > taggingStatus.progress && newStatus.progress < newStatus.total) {
            setDataVersion(v => v + 1);
          }

          // If the job completes or is cancelled, do a final refresh
          if (newStatus.status === 'complete' || newStatus.status === 'cancelled') {
            setDataVersion(v => v + 1);
          }

          setTaggingStatus(newStatus);

        } catch (e) {
          console.error("Failed to poll for tagging status", e);
          // Stop polling on error to avoid spamming
          setTaggingStatus(prev => ({ ...prev, status: 'error', message: 'Polling failed' }));
        }
      }
    }, 3000); // Poll every 3 seconds

    return () => clearInterval(interval);
  }, [user, taggingStatus.status, taggingStatus.progress]);

  useEffect(() => {
    axios.get(`${API_BASE_URL}/api/user`)
      .then(res => setUser(res.data.user || null))
      .catch(() => setUser(null))

      .finally(() => setLoading(false));
  }, []);

  const handleLogout = async () => {
    try {
      await axios.get(`${API_BASE_URL}/auth/logout`);
      setUser(null);
      setPage('home');
    } catch (error) {
      console.error("Logout failed", error);
      alert('Logout failed.');
    }
  };



  const handleVersionClick = () => {
    // Open the specific release page for either the latest available or current version
    const ownerRepo = 'hamzamix/StarWise';
    const versionToOpen = hasUpdate && latestVersion ? latestVersion : currentVersion;
    const url = `https://github.com/${ownerRepo}/releases/tag/v${versionToOpen}`;
    window.open(url, '_blank');
  };

  const fetchStarsAndTags = async () => {
    // Instead of doing a direct sync, trigger background sync for all cases
    const event = new CustomEvent('triggerBackgroundSync');
    window.dispatchEvent(event);
  };

  const startGenerateAllAiTags = async () => {
    // If status is complete, reset to idle first
    if (taggingStatus.status === 'complete') {
      setTaggingStatus({ status: 'idle', progress: 0, total: 0, message: '' });
    }

    try {
      await axios.post(`${API_BASE_URL}/api/ai/start-generate-all-tags`);
      // Immediately update status to kick off polling, backend will provide the real numbers
      setTaggingStatus(prev => ({ ...prev, status: 'running' }));
    } catch (e) {
      console.error(e);
      alert('An error occurred while starting AI tag generation.');
    }
  };

  const resumeTagGeneration = async () => {
    try {
      await axios.post(`${API_BASE_URL}/api/ai/tags/resume`);
      setTaggingStatus(prev => ({ ...prev, status: 'running', lastError: null }));
    } catch (e) {
      console.error(e);
      alert('Failed to resume tag generation.');
    }
  };

  const handleTagButtonClick = () => {
    if (taggingStatus.status === 'running') return;
    
    if (taggingStatus.status === 'paused' || taggingStatus.status === 'paused_rate_limit') {
      resumeTagGeneration();
    } else {
      startGenerateAllAiTags();
    }
  };

  const cancelTagGeneration = async () => {
    try {
      await axios.post(`${API_BASE_URL}/api/ai/tags/cancel`);
      setTaggingStatus(prev => ({ ...prev, status: 'cancelled', isRunning: false }));
    } catch (e) {
      console.error('Failed to cancel tag generation:', e);
    }
  };

  const renderTagButtonContent = () => {
    switch (taggingStatus.status) {
      case 'running':
        return `Generating ${taggingStatus.progress}/${taggingStatus.total}...`;
      case 'paused':
        return 'Paused - Click to Resume';
      case 'paused_rate_limit':
        return 'Rate Limit - Click to Resume';
      case 'complete':
        return 'Tags Generated! Click to Regenerate';
      case 'cancelled':
        return 'Cancelled - Click to Restart';
      case 'error':
        return 'Error - Retry';
      default:
        return 'Generate AI Tags';
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 2 }}>
        <CircularProgress />
        <Typography>{loadingText}</Typography>
      </Box>
    );
  }

  if (!user) {
    return (
      <Container maxWidth="sm" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', textAlign: 'center' }}>
        <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
          <img src="/logo.png" alt="Starwise Logo" style={{ width: 103, height: 103 }} />
          <Typography variant="h2" component="h1">Starwise</Typography>
        </Stack>
        <Typography variant="h6" color="text.secondary" sx={{ mb: 4 }}>
          Your GitHub stars, organized. Automatically tag and categorize your favorite repositories with the power of AI.
        </Typography>
        <Button variant="contained" size="large" startIcon={<GitHubIcon />} href={`${API_BASE_URL}/auth/github`}>
          Sign in with GitHub
        </Button>
      </Container>
    );
  }

  return (
    <>
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          background: (theme) => theme.palette.mode === 'dark' ? 'rgba(13, 17, 23, 0.7)' : 'rgba(255, 255, 255, 0.7)',
          backdropFilter: 'blur(10px)',
          borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
          color: 'text.primary',
        }}
      >
        <Toolbar>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexGrow: 1 }}>
            <img src="/logo.png" alt="Starwise Logo" style={{ width: 28, height: 28 }} />
            <Typography variant="h6" component="div" sx={{ fontWeight: 700 }}>Starwise</Typography>
            <Button color={page === 'home' ? 'primary' : 'inherit'} onClick={() => setPage('home')}>Home</Button>
            <Button color={page === 'discover' ? 'primary' : 'inherit'} onClick={() => setPage('discover')}>Discover</Button>
            <Button color={page === 'lists' ? 'primary' : 'inherit'} onClick={() => setPage('lists')}>Lists</Button>
            <Button color={page === 'backups' ? 'primary' : 'inherit'} onClick={() => setPage('backups')}>Backups</Button>
            <Button color={page === 'analytics' ? 'primary' : 'inherit'} onClick={() => setPage('analytics')}>Insights</Button>
            <Button color={page === 'unstar-history' ? 'primary' : 'inherit'} onClick={() => setPage('unstar-history')}>History</Button>
          </Stack>

          <Stack direction="row" spacing={2} alignItems="center">
            {/* Version Display with Update Notification */}
            <Box sx={{ position: 'relative' }}>
              <Tooltip title={hasUpdate && latestVersion ? `Update available: v${latestVersion}` : `App version: v${currentVersion}`}>
                <Chip
                  label={`v${hasUpdate && latestVersion ? latestVersion : currentVersion}`}
                  size="small"
                  variant="outlined"
                  onClick={handleVersionClick}
                  sx={{
                    cursor: 'pointer',
                    fontSize: '0.7rem',
                    height: 20,
                    '&:hover': {
                      backgroundColor: 'action.hover'
                    }
                  }}
                />
              </Tooltip>
              {hasUpdate && (
                <Box
                  sx={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    width: 8,
                    height: 8,
                    backgroundColor: 'error.main',
                    borderRadius: '50%',
                    animation: 'pulse 2s infinite'
                  }}
                />
              )}
            </Box>
            <Tooltip title={taggingStatus.status === 'paused_rate_limit' && taggingStatus.lastError ? `Error: ${taggingStatus.lastError}` : taggingStatus.status === 'running' ? taggingStatus.message || '' : ''}>
              <span>
                <Button
                  variant="contained"
                  size="small"
                  onClick={(e) => {
                    // Only trigger main button action if not clicking the cancel icon
                    handleTagButtonClick();
                  }}
                  color={taggingStatus.status === 'paused_rate_limit' || taggingStatus.status === 'paused' ? 'warning' : taggingStatus.status === 'cancelled' ? 'inherit' : 'primary'}
                  startIcon={
                    taggingStatus.status === 'running' ? <CircularProgress color="inherit" size={16} /> :
                      taggingStatus.status === 'paused_rate_limit' ? <PauseCircleIcon /> :
                        taggingStatus.status === 'paused' ? <PlayArrowIcon /> :
                          <AutoAwesomeIcon />
                  }
                  sx={{
                    transition: 'all 0.3s ease',
                    position: 'relative',
                    pr: (taggingStatus.status === 'running' || taggingStatus.status === 'paused' || taggingStatus.status === 'paused_rate_limit') ? 4 : 2
                  }}
                >
                  {renderTagButtonContent()}
                  {(taggingStatus.status === 'running' || taggingStatus.status === 'paused' || taggingStatus.status === 'paused_rate_limit') && (
                    <Box
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelTagGeneration();
                      }}
                      sx={{
                        position: 'absolute',
                        right: 4,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 24,
                        height: 24,
                        borderRadius: '4px',
                        '&:hover': {
                          bgcolor: 'rgba(255, 0, 0, 0.2)',
                          color: 'error.main'
                        }
                      }}
                    >
                      <ClearIcon sx={{ fontSize: 16 }} />
                    </Box>
                  )}
                </Button>
              </span>
            </Tooltip>
            <Tooltip title={isActiveSort ? 'Recently active works best after syncing your stars' : (lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleString()}` : '')}>
              <Button
                variant="contained"
                size="small"
                color={isActiveSort ? 'warning' : 'primary'}
                onClick={isActiveSort ? () => {
                  // Trigger background sync for recently active
                  const event = new CustomEvent('triggerBackgroundSync');
                  window.dispatchEvent(event);
                } : fetchStarsAndTags}
                disabled={loading || syncStatus.isSyncing}
                startIcon={syncStatus.isSyncing ? <CircularProgress color="inherit" size={16} /> : null}
                sx={{
                  minWidth: 160,
                  transition: 'all 0.3s ease',
                  position: 'relative',
                  overflow: 'hidden'
                }}
              >
                {syncStatus.isSyncing ? 'Syncing...' : (
                  <Box sx={{ position: 'relative', height: 20, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Typography
                      variant="button"
                      sx={{
                        position: 'absolute',
                        transition: 'all 0.5s ease',
                        opacity: showSyncTimestamp ? 0 : 1,
                        transform: showSyncTimestamp ? 'translateY(-20px)' : 'translateY(0)',
                        whiteSpace: 'nowrap',
                        fontSize: '0.75rem'
                      }}
                    >
                      {isActiveSort ? 'Sync now' : 'Sync GitHub Stars'}
                    </Typography>
                    <Typography
                      variant="button"
                      sx={{
                        position: 'absolute',
                        transition: 'all 0.5s ease',
                        opacity: showSyncTimestamp ? 1 : 0,
                        transform: showSyncTimestamp ? 'translateY(0)' : 'translateY(20px)',
                        whiteSpace: 'nowrap',
                        fontSize: '0.7rem',
                        textTransform: 'none',
                        fontWeight: 600
                      }}
                    >
                      Synced {formatTimeAgo(lastSyncedAt)}
                    </Typography>
                  </Box>
                )}
              </Button>
            </Tooltip>
            <Tooltip title="Account settings">
              <IconButton onClick={(e) => setUserMenuAnchor(e.currentTarget)} size="small">
                <Avatar src={user.photos?.[0]?.value} alt={user.displayName || user.username} sx={{ width: 32, height: 32 }} />
              </IconButton>
            </Tooltip>
            <Menu
              anchorEl={userMenuAnchor}
              open={Boolean(userMenuAnchor)}
              onClose={() => setUserMenuAnchor(null)}
            >
              <MenuItem onClick={() => { setSettingsDialogOpen(true); setUserMenuAnchor(null); }}>Settings</MenuItem>
              <MenuItem onClick={() => { setDiscussDialogOpen(true); setUserMenuAnchor(null); }}>Discuss &amp; feedback</MenuItem>
              <Divider />
              <MenuItem onClick={() => { handleLogout(); setUserMenuAnchor(null); }}>Logout</MenuItem>
            </Menu>
            <Tooltip title="Discuss — suggest a feature or report an issue">
              <IconButton onClick={() => setDiscussDialogOpen(true)} color="inherit" aria-label="Discuss: suggest a feature or report an issue">
                <ForumOutlinedIcon />
              </IconButton>
            </Tooltip>
            <IconButton onClick={toggleTheme} color="inherit">
              {mode === 'dark' ? <Brightness7Icon /> : <Brightness4Icon />}
            </IconButton>
          </Stack>
        </Toolbar>
      </AppBar>
      <Toolbar />
      <main>
        {page === 'home' && <HomePage dataVersion={dataVersion} onForceSync={fetchStarsAndTags} onSuggestSyncActiveChange={setIsActiveSort} tagColors={tagColors} showMessage={showMessage} showConfirm={showConfirm} />}
        {page === 'discover' && <DiscoverPage showMessage={showMessage} onRepoAdded={() => setDataVersion(v => v + 1)} />}
        {page === 'lists' && <ListsPage dataVersion={dataVersion} onForceSync={fetchStarsAndTags} onSuggestSyncActiveChange={setIsActiveSort} tagColors={tagColors} showMessage={showMessage} showConfirm={showConfirm} />}
        {page === 'backups' && <BackupsPage showMessage={showMessage} showConfirm={showConfirm} lists={lists} />}
        {page === 'analytics' && <AnalyticsDashboard tagColors={tagColors} />}
        {page === 'unstar-history' && <UnstarHistoryPage showMessage={showMessage} showConfirm={showConfirm} />}
      </main>
      <ChatDrawer tagColors={tagColors} showMessage={showMessage} />
      <DiscussDialog
        open={discussDialogOpen}
        onClose={() => setDiscussDialogOpen(false)}
        appVersion={currentVersion}
      />
      <SettingsDialog
        open={settingsDialogOpen}
        onClose={() => setSettingsDialogOpen(false)}
        currentProvider={currentProvider}
        onProviderChange={setCurrentProvider}
        onAccentColorChange={setAccentColor}
        onTagColorsChange={setTagColors}
        showMessage={showMessage}
        showConfirm={showConfirm}
      />
      <AppDialog 
        open={dialog.open}
        title={dialog.title}
        message={dialog.message}
        type={dialog.type}
        onConfirm={handleDialogConfirm}
        onCancel={handleDialogCancel}
        accentColor={accentColor}
      />
    </>
  );
}

function AppWrapper() {
  const [mode, setMode] = useState(() => {
    try {
      const savedMode = localStorage.getItem('themeMode');
      return savedMode || 'dark';
    } catch {
      return 'dark';
    }
  });
  const [accentColor, setAccentColor] = useState('#58a6ff');
  const [tagColors, setTagColors] = useState({});

  const toggleTheme = useCallback(() => {
    setMode((prevMode) => {
      const newMode = prevMode === 'light' ? 'dark' : 'light';
      localStorage.setItem('themeMode', newMode);
      return newMode;
    });
  }, []);

  const theme = useMemo(() => {
    const isDefaultBlue = accentColor === '#58a6ff';
    
    return createTheme({
      palette: {
        mode,
        primary: {
          main: accentColor,
        },
        ...(isDefaultBlue ? {
          // Classic GitHub-inspired theme (Old Default)
          ...(mode === 'dark' ? {
            background: { default: '#0d1117', paper: '#161b22' },
            text: { primary: '#c9d1d9', secondary: '#8b949e' },
            divider: 'rgba(240, 246, 252, 0.1)',
          } : {
            background: { default: '#f6f8fa', paper: '#ffffff' },
            text: { primary: '#24292f', secondary: '#57606a' },
            divider: 'rgba(27, 31, 36, 0.15)',
          })
        } : {
          // Modern Vibrant theme (Activated on custom color)
          ...(mode === 'dark' ? {
            background: { default: '#0a0c10', paper: '#12141c' },
            text: { primary: '#f0f6fc', secondary: '#8b949e' },
            secondary: { main: '#1f242c' },
          } : {
            background: { default: '#f8fafc', paper: '#ffffff' },
            text: { primary: '#0f172a', secondary: '#475569' },
            secondary: { main: '#f1f5f9' },
          })
        }),
      },
      typography: {
        fontFamily: isDefaultBlue 
          ? '-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif' 
          : '"Inter", "Outfit", "Roboto", sans-serif',
      },
      components: {
        MuiButton: {
          styleOverrides: {
            root: {
              textTransform: 'none',
              borderRadius: '12px',
              fontWeight: 600,
            }
          }
        },
        MuiPaper: {
          styleOverrides: {
            root: {
              backgroundImage: 'none',
              borderRadius: '12px',
            }
          }
        },
        MuiCard: {
          styleOverrides: {
            root: ({ theme }) => ({
              borderRadius: '12px',
              border: `1px solid ${theme.palette.mode === 'dark' ? 'rgba(240, 246, 252, 0.15)' : 'rgba(27, 31, 36, 0.15)'}`,
              backgroundColor: theme.palette.mode === 'dark' ? '#161b22' : '#ffffff',
              transition: theme.transitions.create(['box-shadow', 'border-color', 'transform'], { duration: 300 }),
              position: 'relative',
              '&:hover': {
                borderColor: theme.palette.primary.main,
                boxShadow: `0 8px 24px ${alpha(theme.palette.primary.main, 0.2)}, 0 0 0 1px ${alpha(theme.palette.primary.main, 0.2)}`,
                transform: 'translateY(-4px)',
                zIndex: 1,
              }
            })
          }
        }
      }
    });
  }, [mode, accentColor]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <GlobalAppStyles />
      <App 
        toggleTheme={toggleTheme} 
        mode={mode} 
        accentColor={accentColor} 
        setAccentColor={setAccentColor}
        tagColors={tagColors}
        setTagColors={setTagColors}
      />
    </ThemeProvider>
  );
}

const container = document.getElementById('root');
const root = createRoot(container);
root.render(
  <React.StrictMode>
    <AppWrapper />
  </React.StrictMode>
);
