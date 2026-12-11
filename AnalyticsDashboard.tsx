import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
    BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer,
    PieChart, Pie, Cell, AreaChart, Area, CartesianGrid
} from 'recharts';
import {
    Box, Typography, Grid, CircularProgress,
    Card, CardContent, Chip, Avatar, useTheme, alpha, GlobalStyles, Stack
} from '@mui/material';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import StarIcon from '@mui/icons-material/Star';
import CodeIcon from '@mui/icons-material/Code';
import TagIcon from '@mui/icons-material/Tag';
import BackupIcon from '@mui/icons-material/Backup';
import ListAltIcon from '@mui/icons-material/ListAlt';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import HealthAndSafetyIcon from '@mui/icons-material/HealthAndSafety';
import ExploreIcon from '@mui/icons-material/Explore';

// In development, frontend runs on 5173 but backend runs on 4000
const isDevelopment = window.location.port === '5173';
const backendPort = isDevelopment ? '4000' : window.location.port;
const API_BASE_URL = `${window.location.protocol}//${window.location.hostname}:${backendPort}`;

// One palette for all charts - harmonizes with the app accent (#58a6ff)
const PALETTE = ['#58a6ff', '#3fb950', '#d29922', '#f85149', '#a371f7', '#db61a2', '#39c5cf', '#7d8590'];

export default function AnalyticsDashboard({ tagColors = {} }) {
    return (
        <>
            <GlobalStyles styles={{
                '.recharts-surface:focus': { outline: 'none !important' },
                '.recharts-wrapper:focus': { outline: 'none !important' },
                '.recharts-wrapper': { outline: 'none !important' },
                'svg:focus': { outline: 'none !important' },
                'div:focus': { outline: 'none !important' },
                '.recharts-responsive-container:focus': { outline: 'none !important' }
            }} />
            <AnalyticsDashboardContent tagColors={tagColors} />
        </>
    );
}

// Count-up animation for stat tiles
function useCountUp(target, duration = 900) {
    const [value, setValue] = useState(0);
    useEffect(() => {
        if (typeof target !== 'number' || Number.isNaN(target)) { setValue(target); return; }
        let raf;
        const start = performance.now();
        const tick = (now) => {
            const p = Math.min((now - start) / duration, 1);
            const eased = 1 - Math.pow(1 - p, 3);
            setValue(Math.round(target * eased));
            if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [target, duration]);
    return value;
}

// The single card vocabulary: 16px radius, hairline border, gentle hover lift
function ChartCard({ title, action, children, sx }) {
    const theme = useTheme();
    return (
        <Card
            elevation={0}
            sx={{
                height: '100%',
                borderRadius: '16px',
                border: `1px solid ${alpha(theme.palette.divider, 0.6)}`,
                bgcolor: alpha(theme.palette.background.paper, 0.55),
                transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                '&:hover': { transform: 'translateY(-2px)', boxShadow: theme.shadows[6] },
                ...sx
            }}
        >
            <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                    <Typography variant="subtitle1" fontWeight={700}>{title}</Typography>
                    {action}
                </Box>
                {children}
            </CardContent>
        </Card>
    );
}

function StatTile({ icon, label, value, sub, color }) {
    const numeric = typeof value === 'number';
    const display = useCountUp(numeric ? value : 0);
    return (
        <Card
            elevation={0}
            sx={{
                height: '100%',
                borderRadius: '16px',
                border: theme => `1px solid ${alpha(theme.palette.divider, 0.6)}`,
                bgcolor: theme => alpha(theme.palette.background.paper, 0.55),
                transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                '&:hover': { transform: 'translateY(-2px)', boxShadow: theme => theme.shadows[6] }
            }}
        >
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2, p: 2.5 }}>
                <Box sx={{
                    p: 1.5,
                    borderRadius: '12px',
                    bgcolor: alpha(color, 0.14),
                    color: color,
                    display: 'flex',
                    flexShrink: 0
                }}>
                    {icon}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, fontSize: '0.68rem' }}>
                        {label}
                    </Typography>
                    <Typography variant="h5" fontWeight={800} sx={{ letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                        {numeric ? display : value}
                    </Typography>
                    {sub && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {sub}
                        </Typography>
                    )}
                </Box>
            </CardContent>
        </Card>
    );
}

function TimeChips({ value, onChange }) {
    const options = [['1m', '30 days'], ['1y', '12 months'], ['all', 'All time']];
    return (
        <Stack direction="row" spacing={0.75}>
            {options.map(([v, label]) => (
                <Chip
                    key={v}
                    label={label}
                    size="small"
                    clickable
                    color={value === v ? 'primary' : 'default'}
                    variant={value === v ? 'filled' : 'outlined'}
                    onClick={() => onChange(v)}
                    sx={{ fontWeight: value === v ? 700 : 400 }}
                />
            ))}
        </Stack>
    );
}

function ActivityArea({ data }) {
    const theme = useTheme();
    const gradientId = 'activityGradient';
    return (
        <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <defs>
                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={theme.palette.primary.main} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={theme.palette.primary.main} stopOpacity={0.02} />
                    </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={alpha(theme.palette.divider, 0.6)} />
                <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: theme.palette.text.secondary, fontSize: 11 }}
                    tickFormatter={(v) => {
                        if (v.length === 7) {
                            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                            return months[parseInt(v.slice(5), 10) - 1] || v;
                        }
                        return v.slice(5);
                    }}
                />
                <YAxis
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    tick={{ fill: theme.palette.text.secondary, fontSize: 11 }}
                />
                <RechartsTooltip
                    contentStyle={{
                        borderRadius: 10,
                        backgroundColor: theme.palette.background.paper,
                        border: `1px solid ${theme.palette.divider}`,
                        color: theme.palette.text.primary,
                        boxShadow: theme.shadows[6]
                    }}
                    labelStyle={{ color: theme.palette.text.secondary }}
                />
                <Area
                    type="monotone"
                    dataKey="count"
                    stroke={theme.palette.primary.main}
                    strokeWidth={2.5}
                    fill={`url(#${gradientId})`}
                    dot={false}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                />
            </AreaChart>
        </ResponsiveContainer>
    );
}

function LanguageDonut({ data, total }) {
    const theme = useTheme();
    const top = data.slice(0, 5);
    const other = data.slice(5).reduce((sum, d) => sum + d.value, 0);
    const slices = other > 0 ? [...top, { name: 'Other', value: other }] : top;

    return (
        <Box>
            <Box sx={{ position: 'relative' }}>
                <ResponsiveContainer width="100%" height={230}>
                    <PieChart>
                        <Pie
                            data={slices}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={68}
                            outerRadius={100}
                            paddingAngle={2}
                            stroke="none"
                            isAnimationActive={false}
                        >
                            {slices.map((entry, index) => (
                                <Cell key={entry.name} fill={PALETTE[index % PALETTE.length]} />
                            ))}
                        </Pie>
                        <RechartsTooltip
                            contentStyle={{
                                borderRadius: 10,
                                backgroundColor: theme.palette.background.paper,
                                border: `1px solid ${theme.palette.divider}`,
                                color: theme.palette.text.primary,
                                boxShadow: theme.shadows[6]
                            }}
                        />
                    </PieChart>
                </ResponsiveContainer>
                <Box sx={{
                    position: 'absolute', top: '46%', left: '50%',
                    transform: 'translate(-50%, -50%)',
                    textAlign: 'center', pointerEvents: 'none'
                }}>
                    <Typography variant="h5" fontWeight={800} sx={{ lineHeight: 1 }}>
                        {total}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">repos</Typography>
                </Box>
            </Box>
            <Stack spacing={0.75} sx={{ mt: 1 }}>
                {slices.map((entry, index) => (
                    <Box key={entry.name} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: PALETTE[index % PALETTE.length], flexShrink: 0 }} />
                        <Typography variant="caption" sx={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {entry.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                            {entry.value} · {total > 0 ? Math.round((entry.value / total) * 100) : 0}%
                        </Typography>
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}

function TagBars({ data, colorMap }) {
    const theme = useTheme();
    return (
        <ResponsiveContainer width="100%" height={Math.max(240, data.length * 32)}>
            <BarChart data={data} layout="vertical" margin={{ left: 4, right: 16, top: 4 }}>
                <CartesianGrid horizontal={false} stroke={alpha(theme.palette.divider, 0.6)} />
                <XAxis type="number" hide />
                <YAxis
                    dataKey="name"
                    type="category"
                    width={130}
                    tick={{ fill: theme.palette.text.secondary, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                />
                <RechartsTooltip
                    cursor={{ fill: alpha(theme.palette.action.hover, 0.4) }}
                    contentStyle={{
                        borderRadius: 10,
                        backgroundColor: theme.palette.background.paper,
                        border: `1px solid ${theme.palette.divider}`,
                        color: theme.palette.text.primary,
                        boxShadow: theme.shadows[6]
                    }}
                />
                <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={16} isAnimationActive={false}>
                    {data.map((entry, index) => (
                        <Cell
                            key={entry.name}
                            fill={colorMap[entry.name] || PALETTE[index % PALETTE.length]}
                        />
                    ))}
                </Bar>
            </BarChart>
        </ResponsiveContainer>
    );
}

function HealthRing({ label, value, total, color }) {
    const raw = total > 0 ? (value / total) * 100 : 0;
    const pct = Math.round(raw);
    const display = raw > 0 && pct === 0 ? '<1%' : `${pct}%`;
    const r = 34;
    const circumference = 2 * Math.PI * r;
    return (
        <Box sx={{ textAlign: 'center' }}>
            <Box sx={{ position: 'relative', width: 84, height: 84, mx: 'auto' }}>
                <svg width={84} height={84} style={{ transform: 'rotate(-90deg)' }}>
                    <circle cx={42} cy={42} r={r} fill="none" stroke={alpha(color, 0.15)} strokeWidth={8} />
                    <circle
                        cx={42} cy={42} r={r} fill="none"
                        stroke={color} strokeWidth={8}
                        strokeDasharray={`${(raw / 100) * circumference} ${circumference}`}
                        strokeLinecap="round"
                        style={{ transition: 'stroke-dasharray 0.9s ease' }}
                    />
                </svg>
                <Typography
                    variant="subtitle2" fontWeight={800}
                    sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                    {display}
                </Typography>
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {label}
            </Typography>
            <Typography variant="caption" color="text.disabled" sx={{ display: 'block' }}>
                {value} of {total}
            </Typography>
        </Box>
    );
}

function ListsBreakdownPanel({ breakdown }) {
    const theme = useTheme();
    const max = Math.max(...(breakdown.top || []).map(l => l.size), 1);
    return (
        <Box>
            <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
                <Chip size="small" label={`${breakdown.total} lists`} />
                <Chip size="small" color="primary" variant="outlined" label={`${breakdown.aiCount} AI`} />
                <Chip size="small" variant="outlined" label={`${breakdown.manualCount} yours`} />
            </Stack>
            {(breakdown.top || []).map(list => (
                <Box key={list.id} sx={{ mb: 1.25 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                        <Typography variant="caption" sx={{ maxWidth: '75%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {list.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">{list.size}</Typography>
                    </Box>
                    <Box sx={{ height: 7, borderRadius: '4px', bgcolor: 'action.hover', overflow: 'hidden' }}>
                        <Box
                            sx={{
                                height: '100%',
                                borderRadius: '4px',
                                width: `${Math.max((list.size / max) * 100, 2)}%`,
                                bgcolor: list.isAIGenerated
                                    ? 'primary.main'
                                    : alpha(theme.palette.primary.main, 0.4),
                                transition: 'width 0.6s ease'
                            }}
                        />
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

function BackupStatsPanel({ stats }) {
    const statusColor = { success: 'success', error: 'error', in_progress: 'warning' };
    const statusLabels = { success: 'Healthy', error: 'Failed', in_progress: 'Running', none: 'No backup' };
    const entries = Object.entries(stats.statuses || {}).sort((a, b) => b[1] - a[1]);
    return (
        <Box>
            <Box sx={{ display: 'flex', gap: 3, mb: 2 }}>
                <Box>
                    <Typography variant="h5" fontWeight={800} color="success.main">{stats.successCount}</Typography>
                    <Typography variant="caption" color="text.secondary">healthy</Typography>
                </Box>
                <Box>
                    <Typography variant="h5" fontWeight={800} color={stats.errorCount > 0 ? 'error.main' : 'text.secondary'}>
                        {stats.errorCount}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">failed</Typography>
                </Box>
                <Box>
                    <Typography variant="h5" fontWeight={800}>{stats.scheduledCount}</Typography>
                    <Typography variant="caption" color="text.secondary">scheduled</Typography>
                </Box>
            </Box>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
                {entries.map(([status, count]) => (
                    <Chip
                        key={status}
                        size="small"
                        label={`${statusLabels[status] || status}: ${count}`}
                        color={statusColor[status] || 'default'}
                        variant={status === 'success' || status === 'error' ? 'filled' : 'outlined'}
                    />
                ))}
            </Stack>
            {stats.lastBackupAt && (
                <Typography variant="caption" color="text.secondary">
                    Last backup: {new Date(stats.lastBackupAt).toLocaleString()}
                </Typography>
            )}
        </Box>
    );
}

function TopReposPanel({ repos }) {
    return (
        <Grid container spacing={1}>
            {repos.map((repo, index) => (
                <Grid item xs={12} sm={6} key={repo.full_name}>
                    <Box sx={{
                        display: 'flex', alignItems: 'center', gap: 1.5,
                        p: 1, borderRadius: '10px',
                        transition: 'background-color 0.15s ease',
                        '&:hover': { bgcolor: 'action.hover' }
                    }}>
                        <Avatar
                            src={repo.avatar_url || undefined}
                            sx={{ width: 32, height: 32, fontSize: 14, bgcolor: 'action.hover' }}
                        >
                            {repo.full_name[0]?.toUpperCase()}
                        </Avatar>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography
                                component="a"
                                href={repo.html_url}
                                target="_blank"
                                rel="noopener"
                                variant="body2"
                                fontWeight={600}
                                sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                            >
                                {repo.full_name}
                            </Typography>
                            <Stack direction="row" spacing={0.5} sx={{ overflow: 'hidden' }}>
                                {repo.language && <Chip size="small" label={repo.language} sx={{ height: 18, fontSize: '0.62rem' }} />}
                                {(repo.aiTags || []).slice(0, 2).map(tag => (
                                    <Chip key={tag} size="small" label={tag} variant="outlined" sx={{ height: 18, fontSize: '0.62rem' }} />
                                ))}
                            </Stack>
                        </Box>
                        <Chip
                            size="small"
                            icon={<StarIcon sx={{ fontSize: '0.85rem !important' }} />}
                            label={repo.stargazers_count}
                            sx={{ flexShrink: 0, fontWeight: 700 }}
                        />
                    </Box>
                </Grid>
            ))}
        </Grid>
    );
}

function AnalyticsDashboardContent({ tagColors }) {
    const theme = useTheme();
    const [summary, setSummary] = useState(null);
    const [activity, setActivity] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [timeRange, setTimeRange] = useState('1y');

    const fetchSummary = async () => {
        try {
            const res = await axios.get(`${API_BASE_URL}/api/analytics/summary`);
            setSummary(res.data);
            setError(null);
        } catch (e) {
            setError(e.response?.data?.error || 'Failed to load insights');
        } finally {
            setLoading(false);
        }
    };

    const fetchActivity = async (range) => {
        try {
            const res = await axios.get(`${API_BASE_URL}/api/analytics/activity?range=${range}`);
            setActivity(Array.isArray(res.data) ? res.data : []);
        } catch (e) {
            // Activity is a nice-to-have; the page still works without it
        }
    };

    useEffect(() => { fetchSummary(); }, []);
    useEffect(() => { fetchActivity(timeRange); }, [timeRange]);

    // Case-insensitive lookup: the analytics API normalizes tags to lowercase
    const colorMap = useMemo(() => {
        const map = {};
        for (const [key, value] of Object.entries(tagColors || {})) {
            map[key.toLowerCase()] = value;
        }
        return map;
    }, [tagColors]);

    if (loading) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
                <CircularProgress />
            </Box>
        );
    }

    if (error) {
        return (
            <Box sx={{ p: 4, textAlign: 'center' }}>
                <Typography color="error" sx={{ mb: 2 }}>{error}</Typography>
                <Chip label="Retry" clickable color="primary" onClick={() => { setLoading(true); fetchSummary(); }} />
            </Box>
        );
    }

    if (!summary || !summary.totalStars) {
        return (
            <Box sx={{ p: 6, textAlign: 'center' }}>
                <ExploreIcon sx={{ fontSize: 48, color: 'text.disabled', mb: 1 }} />
                <Typography variant="h6" sx={{ mb: 0.5 }}>Nothing to analyze yet</Typography>
                <Typography variant="body2" color="text.secondary">
                    Star some repositories and your insights will appear here.
                </Typography>
            </Box>
        );
    }

    const { totalStars, topLanguages, topTags, health, listsBreakdown, topRepos, backupStats } = summary;
    const pct = (n) => {
        if (totalStars <= 0) return 0;
        const raw = (n / totalStars) * 100;
        const rounded = Math.round(raw);
        return raw > 0 && rounded === 0 ? '<1%' : rounded;
    };

    return (
        <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1280, margin: '0 auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
                <TrendingUpIcon color="primary" />
                <Typography variant="h5" fontWeight={800}>Trends & Insights</Typography>
            </Box>

            <Grid container spacing={3}>
                {/* Row 1 - hero stats */}
                <Grid item xs={12} sm={6} md={3}>
                    <StatTile icon={<StarIcon />} label="Starred Repos" value={totalStars} color="#58a6ff" />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                    <StatTile
                        icon={<TagIcon />} label="AI Tagged"
                        value={pct(health.tagged)} sub={`${health.tagged} of ${totalStars} repos`}
                        color="#3fb950"
                    />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                    <StatTile
                        icon={<CodeIcon />} label="In Lists"
                        value={pct(health.listed)} sub={`${health.listed} of ${totalStars} repos`}
                        color="#d29922"
                    />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                    <StatTile
                        icon={<BackupIcon />} label="Backed Up"
                        value={pct(health.backedUp)} sub={`${health.backedUp} of ${totalStars} repos`}
                        color="#a371f7"
                    />
                </Grid>

                {/* Row 2 - activity + language donut */}
                <Grid item xs={12} md={8}>
                    <ChartCard
                        title="Starring Activity"
                        action={<TimeChips value={timeRange} onChange={setTimeRange} />}
                    >
                        {activity.length === 0 ? (
                            <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
                                No starring activity in this range.
                            </Typography>
                        ) : (
                            <ActivityArea data={activity} />
                        )}
                    </ChartCard>
                </Grid>
                <Grid item xs={12} md={4}>
                    <ChartCard title="Languages">
                        <LanguageDonut data={topLanguages || []} total={totalStars} />
                    </ChartCard>
                </Grid>

                {/* Row 3 - tags + collection health */}
                <Grid item xs={12} md={7}>
                    <ChartCard title="Top Tags" action={<Chip size="small" label={`${(topTags || []).length} tags`} />}>
                        {(topTags || []).length === 0 ? (
                            <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
                                No tags yet - run AI tagging to fill this up.
                            </Typography>
                        ) : (
                            <TagBars data={topTags} colorMap={colorMap} />
                        )}
                    </ChartCard>
                </Grid>
                <Grid item xs={12} md={5}>
                    <ChartCard
                        title="Collection Health"
                        action={<HealthAndSafetyIcon color="primary" fontSize="small" />}
                    >
                        <Stack direction="row" spacing={2} justifyContent="space-around" sx={{ py: 1 }}>
                            <HealthRing label="Tagged" value={health.tagged} total={totalStars} color="#3fb950" />
                            <HealthRing label="Listed" value={health.listed} total={totalStars} color="#58a6ff" />
                            <HealthRing label="Backed up" value={health.backedUp} total={totalStars} color="#a371f7" />
                        </Stack>
                        {health.tagged < totalStars && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', mt: 1 }}>
                                {totalStars - health.tagged} repos still untagged
                            </Typography>
                        )}
                    </ChartCard>
                </Grid>

                {/* Row 4 - lists + backups */}
                <Grid item xs={12} md={6}>
                    <ChartCard title="Lists Breakdown" action={<ListAltIcon color="primary" fontSize="small" />}>
                        <ListsBreakdownPanel breakdown={listsBreakdown} />
                    </ChartCard>
                </Grid>
                <Grid item xs={12} md={6}>
                    <ChartCard title="Backups" action={<BackupIcon color="primary" fontSize="small" />}>
                        <BackupStatsPanel stats={backupStats} />
                    </ChartCard>
                </Grid>

                {/* Row 5 - leaderboard */}
                <Grid item xs={12}>
                    <ChartCard
                        title="Most Starred Repositories"
                        action={<EmojiEventsIcon color="primary" fontSize="small" />}
                    >
                        <TopReposPanel repos={topRepos || []} />
                    </ChartCard>
                </Grid>
            </Grid>
        </Box>
    );
}
