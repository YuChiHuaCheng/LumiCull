import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import appIcon from '../../assets/app-icon.png';
import {
    Aperture,
    ArrowRight,
    ChevronDown,
    ChevronRight,
    Folder,
    FolderOpen,
    Keyboard,
    LayoutGrid,
    Moon,
    Pin,
    PinOff,
    Plus,
    Search,
    Settings,
    Sun,
} from 'lucide-react';

const RAIL_WIDTH = 64;
const MIN_WIDTH = 204;
const MAX_WIDTH = 300;
const COLLAPSE_THRESHOLD = 144;
const EXPAND_THRESHOLD = 112;

function FolderTreeRow({
    node,
    activeFolder,
    onSelectFolder,
    expandedPaths,
    onToggleExpand,
}) {
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedPaths.has(node.path);
    const isActive = activeFolder === node.path;

    return (
        <div>
            <div
                className={`group relative flex items-center gap-1 rounded-[7px] pr-2 text-[12px] transition-colors duration-[80ms] ${
                    isActive
                        ? 'mac-nav-pill-active font-medium'
                        : 'text-app-text-secondary hover:bg-black/[0.045] hover:text-app-text dark:hover:bg-white/[0.045]'
                }`}
                style={{ paddingLeft: `${8 + node.depth * 12}px` }}
            >
                {hasChildren ? (
                    <button
                        type="button"
                        aria-label={isExpanded ? `收起 ${node.name}` : `展开 ${node.name}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleExpand(node.path);
                        }}
                        className="flex h-6 w-4 shrink-0 items-center justify-center opacity-65 hover:opacity-100"
                    >
                        {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    </button>
                ) : (
                    <span className="w-4 shrink-0" />
                )}

                <button
                    type="button"
                    onClick={() => onSelectFolder(node.path)}
                    title={node.path || '根目录'}
                    className="flex min-w-0 flex-1 items-center gap-1.5 py-[5px] text-left"
                >
                    {isActive || isExpanded ? (
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 opacity-85" strokeWidth={1.7} />
                    ) : (
                        <Folder className="h-3.5 w-3.5 shrink-0 opacity-70" strokeWidth={1.6} />
                    )}
                    <span className="min-w-0 flex-1 truncate">{node.name}</span>
                    <span className={`shrink-0 font-mono text-[10px] tabular-nums ${isActive ? 'opacity-75' : 'opacity-55'}`}>
                        {node.totalCount}
                    </span>
                </button>
            </div>

            {hasChildren && isExpanded && (
                <div className="mt-0.5 space-y-0.5">
                    {node.children.map((child) => (
                        <FolderTreeRow
                            key={child.path}
                            node={child}
                            activeFolder={activeFolder}
                            onSelectFolder={onSelectFolder}
                            expandedPaths={expandedPaths}
                            onToggleExpand={onToggleExpand}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

export default function Sidebar({
    activePage,
    onNavigate,
    onOpenShortcuts,
    isLightTheme = false,
    onToggleTheme,
    hasUpdateAvailable = false,
    clearGlass = false,
    collapsed = false,
    onToggleCollapse,
    onSetCollapsed,
    overlayMode = false,
    pinned = false,
    onTogglePin,
    sidebarWidth = 240,
    onChangeSidebarWidth,
    isResizing = false,
    onResizingChange,
    projects = [],
    currentProjectId = '',
    onSelectProject,
    onQuickImport,
    folderIndex = null,
    activeFolder = null,
    onSelectFolder,
}) {
    const [projectsPopoverOpen, setProjectsPopoverOpen] = useState(false);
    const [popoverQuery, setPopoverQuery] = useState('');
    const [expandedFolders, setExpandedFolders] = useState(() => new Set(['']));
    const [tooltip, setTooltip] = useState(null); // { label, hint, top }
    const popoverRef = useRef(null);
    const searchInputRef = useRef(null);

    const showExpanded = !collapsed;
    const isOverlayOpen = overlayMode && showExpanded;

    // Clear collapsed tooltip whenever sidebar expands or starts resizing
    useEffect(() => {
        if (showExpanded || isResizing) setTooltip(null);
    }, [showExpanded, isResizing]);

    // Auto-expand ancestor paths whenever activeFolder changes
    useEffect(() => {
        if (!activeFolder) return;
        const parts = activeFolder.split('/').filter(Boolean);
        setExpandedFolders((prev) => {
            const next = new Set(prev);
            next.add('');
            let acc = '';
            for (const part of parts) {
                acc = acc ? `${acc}/${part}` : part;
                next.add(acc);
            }
            return next;
        });
    }, [activeFolder]);

    // Close projects popover on outside click or Escape; open on Cmd/Ctrl+K
    useEffect(() => {
        const onKeyDown = (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setProjectsPopoverOpen((open) => !open);
                return;
            }
            if (e.key === 'Escape' && projectsPopoverOpen) {
                setProjectsPopoverOpen(false);
            }
        };
        const onPointerDown = (e) => {
            if (projectsPopoverOpen && popoverRef.current && !popoverRef.current.contains(e.target)) {
                setProjectsPopoverOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('pointerdown', onPointerDown);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('pointerdown', onPointerDown);
        };
    }, [projectsPopoverOpen]);

    useEffect(() => {
        if (projectsPopoverOpen) {
            setPopoverQuery('');
            requestAnimationFrame(() => searchInputRef.current?.focus());
        }
    }, [projectsPopoverOpen]);

    const toggleExpandFolder = (folderPath) => {
        setExpandedFolders((prev) => {
            const next = new Set(prev);
            if (next.has(folderPath)) next.delete(folderPath);
            else next.add(folderPath);
            return next;
        });
    };

    const showRailTooltip = useCallback((event, label, hint = '') => {
        if (showExpanded || isResizing) return;
        const rect = event.currentTarget.getBoundingClientRect();
        setTooltip({ label, hint, top: Math.round(rect.top + rect.height / 2) });
    }, [showExpanded, isResizing]);

    const hideRailTooltip = useCallback(() => setTooltip(null), []);

    // Right-edge drag-to-resize (auto-snaps collapsed below COLLAPSE_THRESHOLD)
    const handleResizePointerDown = useCallback((event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        setTooltip(null);
        onResizingChange?.(true);

        let collapsedDuringDrag = collapsed;

        const onPointerMove = (moveEvent) => {
            const x = moveEvent.clientX;
            if (collapsedDuringDrag) {
                if (x >= EXPAND_THRESHOLD) {
                    collapsedDuringDrag = false;
                    onSetCollapsed?.(false);
                    onChangeSidebarWidth?.(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(x))));
                }
                return;
            }
            if (x < COLLAPSE_THRESHOLD) {
                collapsedDuringDrag = true;
                onSetCollapsed?.(true);
                return;
            }
            const nextWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(x)));
            onChangeSidebarWidth?.(nextWidth);
        };

        const onPointerUp = () => {
            onResizingChange?.(false);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerUp);
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
    }, [collapsed, onChangeSidebarWidth, onResizingChange, onSetCollapsed]);

    const filteredProjects = popoverQuery.trim()
        ? projects.filter((p) =>
            `${p.name || ''} ${p.path || ''}`.toLowerCase().includes(popoverQuery.trim().toLowerCase())
        )
        : projects.slice(0, 6);

    const currentProject = projects.find((p) => p.id === currentProjectId) || null;
    const showFolderSection = activePage === 'culling' && Boolean(currentProject && folderIndex);
    const rootFolderLabel = currentProject?.name
        || currentProject?.path?.split(/[\\/]/).filter(Boolean).pop()
        || '全部照片';
    const activeFolderNode = activeFolder !== null ? folderIndex?.byPath?.get(activeFolder) : null;
    const folderRailTooltipLabel = activeFolderNode
        ? `当前目录：${activeFolderNode.name}`
        : (folderIndex?.hasSubfolders ? '项目文件夹' : rootFolderLabel);
    const folderRailTooltipHint = folderIndex?.hasSubfolders
        ? `${folderIndex.subfolderCount} 个子目录`
        : `${folderIndex?.root?.totalCount || 0} 张`;

    const themeButtonTitle = isLightTheme ? '切换到深色暗房' : '切换到浅色画廊';
    const labelStateClass = showExpanded ? 'sidebar-label-visible' : 'sidebar-label-hidden';

    const handleFolderPick = (folderPath) => {
        onSelectFolder?.(folderPath);
        if (overlayMode) {
            onSetCollapsed?.(true);
        }
    };

    const handleNavPick = (page) => {
        setProjectsPopoverOpen(false);
        setTooltip(null);
        onNavigate(page);
    };

    // Layout flow reserves 64px in Overlay mode (so Photo Stage & Filmstrip never shift),
    // and smoothly animates 64px ↔ sidebarWidth (240px) in Push mode.
    const flowSlotWidth = overlayMode ? RAIL_WIDTH : (showExpanded ? sidebarWidth : RAIL_WIDTH);
    const actualSidebarWidth = showExpanded ? sidebarWidth : RAIL_WIDTH;

    return (
        <>
            {/* Click-away backdrop for Culling Overlay Drawer */}
            {isOverlayOpen && (
                <div
                    aria-hidden="true"
                    onPointerDown={() => onSetCollapsed?.(true)}
                    className="fixed inset-0 top-[44px] z-30 bg-transparent"
                />
            )}

            {/* Outer flow slot: fixed 64px in Overlay mode, animated width in Push mode */}
            <div
                className={`relative h-full shrink-0 select-none ${isResizing ? 'sidebar-resizing' : 'sidebar-motion'}`}
                style={{ width: flowSlotWidth }}
            >
                {/* Single Unified Sidebar (240px ↔ 64px) — Brand, Search, Workspace, Folders, Footer all locked on x=32px */}
                <aside
                    data-clear-glass={clearGlass ? 'true' : 'false'}
                    aria-label={showExpanded ? '主导航栏' : '极简导航栏'}
                    className={`mac-sidebar flex h-full flex-col overflow-hidden pb-3 pt-3 ${
                        overlayMode ? 'absolute inset-y-0 left-0 z-40' : 'relative w-full'
                    } ${isResizing ? 'sidebar-resizing' : 'sidebar-motion'} ${
                        isOverlayOpen ? 'sidebar-overlay-shadow' : ''
                    }`}
                    style={{ width: actualSidebarWidth }}
                >
                    {/* Row 1: LumiCull | 择光 Brand Header inside Sidebar (Icon centered at x=32px in BOTH 240px & 64px) */}
                    <div className="flex shrink-0 items-center px-3">
                        <button
                            type="button"
                            onClick={() => handleNavPick('overview')}
                            title={showExpanded ? '返回项目库 — LumiCull | 择光' : 'LumiCull · 择光'}
                            onMouseEnter={(e) => showRailTooltip(e, 'LumiCull', '择光')}
                            onMouseLeave={hideRailTooltip}
                            className="flex h-10 min-w-0 flex-1 items-center rounded-[8px] text-left transition-opacity hover:opacity-90"
                        >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center">
                                <img
                                    src={appIcon}
                                    alt="LumiCull 择光"
                                    draggable={false}
                                    className="h-[28px] w-[28px] shrink-0 rounded-[7px] object-cover ring-1 ring-black/10 dark:ring-white/12"
                                />
                            </span>
                            <span className={`sidebar-label flex min-w-0 items-center gap-2 pl-1 leading-none ${labelStateClass}`}>
                                <span className="text-[14px] font-semibold tracking-[-0.02em] text-app-text">
                                    LumiCull
                                </span>
                                <span
                                    aria-hidden="true"
                                    className="h-3 w-px shrink-0 bg-black/15 dark:bg-white/15"
                                />
                                <span className="text-[12px] font-normal tracking-[0.02em] text-app-text-secondary">
                                    择光
                                </span>
                            </span>
                        </button>

                        {/* Pin button in Culling mode: toggle Overlay Drawer ↔ Pinned Push Sidebar */}
                        {activePage === 'culling' && onTogglePin && showExpanded && (
                            <button
                                type="button"
                                aria-label={pinned ? '取消固定侧边栏' : '固定侧边栏'}
                                aria-pressed={pinned}
                                title={pinned ? '取消固定（切换为悬浮抽屉）' : '固定侧边栏（切换为常驻推挤）'}
                                onClick={onTogglePin}
                                className={`sidebar-label-visible ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] transition-colors duration-hover ${
                                    pinned
                                        ? 'bg-accent/15 text-accent hover:bg-accent/25'
                                        : 'text-app-text-tertiary hover:bg-black/[0.06] hover:text-app-text dark:hover:bg-white/[0.06]'
                                }`}
                            >
                                {pinned ? (
                                    <PinOff className="h-[13px] w-[13px]" strokeWidth={1.8} />
                                ) : (
                                    <Pin className="h-[13px] w-[13px]" strokeWidth={1.7} />
                                )}
                            </button>
                        )}
                    </div>

                    {/* Row 2: Search / Quick Project Switch (exact h-9, icon locked at x=32px) */}
                    <div className="mt-2.5 shrink-0 px-3">
                        <button
                            type="button"
                            aria-label="快速切换项目"
                            title="快速切换项目 (⌘K)"
                            onClick={() => {
                                setTooltip(null);
                                setProjectsPopoverOpen((v) => !v);
                            }}
                            onMouseEnter={(e) => showRailTooltip(e, '快速切换项目', '⌘K')}
                            onMouseLeave={hideRailTooltip}
                            className={`flex h-9 w-full items-center rounded-[8px] text-[12px] text-app-text-secondary transition-colors duration-[120ms] ${
                                showExpanded
                                    ? 'mac-glass-search pr-2.5'
                                    : 'border border-transparent bg-transparent hover:bg-black/[0.06] hover:text-app-text dark:hover:bg-white/[0.06]'
                            }`}
                        >
                            <span className="flex h-9 w-10 shrink-0 items-center justify-center">
                                <Search className="h-[15px] w-[15px] opacity-80" strokeWidth={1.75} />
                            </span>
                            <span className={`sidebar-label flex min-w-0 flex-1 items-center gap-1.5 ${labelStateClass}`}>
                                <span className="flex-1 truncate text-left">快速切换项目</span>
                                <kbd className="shrink-0 rounded-[4px] border border-app-border bg-input px-1.5 py-[1px] font-mono text-[9.5px] text-app-text-tertiary">
                                    ⌘K
                                </kbd>
                            </span>
                        </button>
                    </div>

                    {/* Scrollable Middle: Workspace + Folder Tree */}
                    <div className="flex-1 overflow-y-auto overflow-x-hidden px-3">
                        {/* Fixed-height h-6 Section Header / Hairline Divider Slot (Zero Y-axis Jump!) */}
                        <div className="relative mb-1 mt-3 flex h-6 shrink-0 items-center">
                            <span
                                aria-hidden={!showExpanded}
                                className={`sidebar-label pl-3 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-app-text-tertiary ${labelStateClass}`}
                            >
                                工作区
                            </span>
                            <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute left-[10px] top-1/2 h-px w-5 -translate-y-1/2 bg-[color:var(--hairline)] transition-opacity duration-150 ${
                                    showExpanded ? 'opacity-0' : 'opacity-100'
                                }`}
                            />
                        </div>

                        {/* Primary Workspace Nav Items (h-9 with fixed w-10 icon slot -> 0px X/Y jump) */}
                        <nav className="space-y-1">
                            <button
                                type="button"
                                aria-label="项目库"
                                aria-current={activePage === 'overview' ? 'page' : undefined}
                                title={showExpanded ? undefined : `项目库 (${projects.length})`}
                                onClick={() => handleNavPick('overview')}
                                onMouseEnter={(e) => showRailTooltip(e, '项目库', `${projects.length}`)}
                                onMouseLeave={hideRailTooltip}
                                className={`mac-nav-pill !h-9 !gap-0 !rounded-[8px] !px-0 !py-0 ${activePage === 'overview' ? 'mac-nav-pill-active' : ''}`}
                            >
                                <span className="flex h-9 w-10 shrink-0 items-center justify-center">
                                    <LayoutGrid className="h-[16px] w-[16px]" strokeWidth={1.75} />
                                </span>
                                <span className={`sidebar-label flex min-w-0 flex-1 items-center pr-3 ${labelStateClass}`}>
                                    <span className="flex-1 truncate text-left">项目库</span>
                                    <span className={`ml-1.5 shrink-0 font-mono text-[10.5px] tabular-nums ${activePage === 'overview' ? 'opacity-65' : 'text-app-text-tertiary'}`}>
                                        {projects.length}
                                    </span>
                                </span>
                            </button>

                            <button
                                type="button"
                                aria-label="选片台"
                                aria-current={activePage === 'culling' ? 'page' : undefined}
                                title={showExpanded ? undefined : '选片台'}
                                onClick={() => handleNavPick('culling')}
                                onMouseEnter={(e) => showRailTooltip(e, '选片台')}
                                onMouseLeave={hideRailTooltip}
                                className={`mac-nav-pill !h-9 !gap-0 !rounded-[8px] !px-0 !py-0 ${activePage === 'culling' ? 'mac-nav-pill-active' : ''}`}
                            >
                                <span className="flex h-9 w-10 shrink-0 items-center justify-center">
                                    <Aperture className="h-[16px] w-[16px]" strokeWidth={1.75} />
                                </span>
                                <span className={`sidebar-label flex min-w-0 flex-1 items-center pr-2.5 ${labelStateClass}`}>
                                    <span className="flex-1 truncate text-left">选片台</span>
                                    <ChevronRight
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setProjectsPopoverOpen((v) => !v);
                                        }}
                                        className={`h-3.5 w-3.5 shrink-0 transition-opacity ${
                                            projectsPopoverOpen ? 'opacity-100' : 'opacity-55 hover:opacity-100'
                                        }`}
                                    />
                                </span>
                            </button>

                            <button
                                type="button"
                                aria-label="设置"
                                aria-current={activePage === 'preferences' ? 'page' : undefined}
                                title={showExpanded ? undefined : '设置'}
                                onClick={() => handleNavPick('preferences')}
                                onMouseEnter={(e) => showRailTooltip(e, '设置', hasUpdateAvailable ? '有新版本' : '')}
                                onMouseLeave={hideRailTooltip}
                                className={`mac-nav-pill !h-9 !gap-0 !rounded-[8px] !px-0 !py-0 ${activePage === 'preferences' ? 'mac-nav-pill-active' : ''}`}
                            >
                                <span className="relative flex h-9 w-10 shrink-0 items-center justify-center">
                                    <Settings className="h-[16px] w-[16px]" strokeWidth={1.75} />
                                    {hasUpdateAvailable && !showExpanded && (
                                        <span
                                            aria-label="有可用更新"
                                            className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent"
                                        />
                                    )}
                                </span>
                                <span className={`sidebar-label flex min-w-0 flex-1 items-center pr-3 ${labelStateClass}`}>
                                    <span className="flex-1 truncate text-left">设置</span>
                                    {hasUpdateAvailable && (
                                        <span
                                            aria-label="有可用更新"
                                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                                        />
                                    )}
                                </span>
                            </button>
                        </nav>

                        {/* PROJECT FOLDERS SECTION (Locked Y-axis icon in collapsed rail + full tree when expanded) */}
                        {showFolderSection && (
                            <div>
                                <div className="relative mb-1 mt-3.5 flex h-6 shrink-0 items-center">
                                    <div className={`sidebar-label flex w-full items-center justify-between pl-3 pr-2.5 ${labelStateClass}`}>
                                        <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-app-text-tertiary">
                                            文件夹
                                        </span>
                                        <span className="font-mono text-[10px] text-app-text-tertiary">
                                            {folderIndex.hasSubfolders ? `${folderIndex.subfolderCount} 个子目录` : '1 个目录'}
                                        </span>
                                    </div>
                                    <span
                                        aria-hidden="true"
                                        className={`pointer-events-none absolute left-[10px] top-1/2 h-px w-5 -translate-y-1/2 bg-[color:var(--hairline)] transition-opacity duration-150 ${
                                            showExpanded ? 'opacity-0' : 'opacity-100'
                                        }`}
                                    />
                                </div>

                                <div className="space-y-0.5">
                                    <button
                                        type="button"
                                        aria-label={showExpanded ? '全部照片' : '查看项目目录树'}
                                        title={showExpanded ? (folderIndex.hasSubfolders ? '查看项目全部照片' : (currentProject?.path || rootFolderLabel)) : `${folderRailTooltipLabel} · ${folderRailTooltipHint}`}
                                        onClick={() => {
                                            if (!showExpanded) {
                                                setTooltip(null);
                                                onSetCollapsed ? onSetCollapsed(false) : onToggleCollapse?.();
                                                return;
                                            }
                                            handleFolderPick(null);
                                        }}
                                        onMouseEnter={(e) => showRailTooltip(e, folderRailTooltipLabel, folderRailTooltipHint)}
                                        onMouseLeave={hideRailTooltip}
                                        className={`mac-nav-pill !h-9 !gap-0 !rounded-[8px] !px-0 !py-0 text-[12px] ${
                                            showExpanded && activeFolder === null ? 'mac-nav-pill-active' : ''
                                        }`}
                                    >
                                        <span className="relative flex h-9 w-10 shrink-0 items-center justify-center">
                                            <FolderOpen className="h-[15px] w-[15px] opacity-85" strokeWidth={1.7} />
                                            {!showExpanded && activeFolder !== null && (
                                                <span
                                                    aria-label="已筛选子目录"
                                                    className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent"
                                                />
                                            )}
                                        </span>
                                        <span className={`sidebar-label flex min-w-0 flex-1 items-center pr-3 ${labelStateClass}`}>
                                            <span className="flex-1 truncate text-left">
                                                {folderIndex.hasSubfolders ? '全部照片' : rootFolderLabel}
                                            </span>
                                            <span className={`ml-1.5 shrink-0 font-mono text-[10px] tabular-nums ${activeFolder === null ? 'opacity-70' : 'opacity-55'}`}>
                                                {folderIndex.root.totalCount}
                                            </span>
                                        </span>
                                    </button>

                                    {/* Subfolder tree rows */}
                                    {folderIndex.hasSubfolders && (
                                        <div
                                            aria-hidden={!showExpanded}
                                            className={`space-y-0.5 overflow-hidden ${
                                                showExpanded
                                                    ? 'max-h-[1200px] opacity-100 transition-opacity duration-[110ms] ease-out delay-[85ms]'
                                                    : 'pointer-events-none max-h-0 opacity-0 transition-opacity duration-[80ms] ease-out'
                                            }`}
                                        >
                                            {folderIndex.root.children.map((child) => (
                                                <FolderTreeRow
                                                    key={child.path}
                                                    node={child}
                                                    activeFolder={activeFolder}
                                                    onSelectFolder={handleFolderPick}
                                                    expandedPaths={expandedFolders}
                                                    onToggleExpand={toggleExpandFolder}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Footer: Shortcuts + Direct Light/Dark Toggle */}
                    {(onOpenShortcuts || onToggleTheme) && (
                        <div className="mt-2 shrink-0 border-t border-[color:var(--hairline)] px-3 pt-2.5">
                            {showExpanded ? (
                                <div className="flex items-center justify-between gap-1">
                                    {onOpenShortcuts ? (
                                        <button
                                            type="button"
                                            onClick={onOpenShortcuts}
                                            title="快捷键速查 (?)"
                                            className="flex h-8 min-w-0 flex-1 items-center rounded-[7px] text-[12px] font-medium text-app-text-secondary transition-colors duration-hover hover:bg-black/[0.06] hover:text-app-text dark:hover:bg-white/[0.06]"
                                        >
                                            <span className="flex h-8 w-10 shrink-0 items-center justify-center">
                                                <Keyboard className="h-[15px] w-[15px] opacity-75" strokeWidth={1.65} />
                                            </span>
                                            <span className={`sidebar-label truncate pr-2 ${labelStateClass}`}>快捷键</span>
                                        </button>
                                    ) : (
                                        <span className="flex-1" />
                                    )}

                                    {onToggleTheme && (
                                        <button
                                            type="button"
                                            onClick={onToggleTheme}
                                            aria-label={themeButtonTitle}
                                            title={themeButtonTitle}
                                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] text-app-text-secondary transition-colors duration-hover hover:bg-black/[0.06] hover:text-app-text dark:hover:bg-white/[0.06]"
                                        >
                                            {isLightTheme ? (
                                                <Moon className="h-[15px] w-[15px]" strokeWidth={1.7} />
                                            ) : (
                                                <Sun className="h-[15px] w-[15px]" strokeWidth={1.7} />
                                            )}
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <div className="flex flex-col items-center gap-1">
                                    {onOpenShortcuts && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTooltip(null);
                                                onOpenShortcuts();
                                            }}
                                            aria-label="快捷键速查"
                                            title="快捷键速查 (?)"
                                            onMouseEnter={(e) => showRailTooltip(e, '快捷键速查', '?')}
                                            onMouseLeave={hideRailTooltip}
                                            className="flex h-9 w-10 items-center justify-center rounded-[8px] text-app-text-secondary transition-colors duration-hover hover:bg-black/[0.06] hover:text-app-text dark:hover:bg-white/[0.06]"
                                        >
                                            <Keyboard className="h-[15px] w-[15px]" strokeWidth={1.65} />
                                        </button>
                                    )}
                                    {onToggleTheme && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTooltip(null);
                                                onToggleTheme();
                                            }}
                                            aria-label={themeButtonTitle}
                                            title={themeButtonTitle}
                                            onMouseEnter={(e) => showRailTooltip(e, themeButtonTitle)}
                                            onMouseLeave={hideRailTooltip}
                                            className="flex h-9 w-10 items-center justify-center rounded-[8px] text-app-text-secondary transition-colors duration-hover hover:bg-black/[0.06] hover:text-app-text dark:hover:bg-white/[0.06]"
                                        >
                                            {isLightTheme ? (
                                                <Moon className="h-[15px] w-[15px]" strokeWidth={1.7} />
                                            ) : (
                                                <Sun className="h-[15px] w-[15px]" strokeWidth={1.7} />
                                            )}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Right-edge resize handle (drag left past 144px to snap-collapse, or drag right from rail to expand) */}
                    {onChangeSidebarWidth && (
                        <div
                            role="separator"
                            aria-orientation="vertical"
                            aria-label="调整侧边栏宽度"
                            data-dragging={isResizing ? 'true' : 'false'}
                            onPointerDown={handleResizePointerDown}
                            className="sidebar-resize-handle"
                        />
                    )}
                </aside>
            </div>

            {/* Instant Crisp Rail Hover Tooltip (portaled so overflow-hidden never clips it) */}
            {tooltip && !showExpanded && createPortal(
                <div
                    role="tooltip"
                    className="pointer-events-none fixed z-[80] flex -translate-y-1/2 items-center gap-2 rounded-[7px] border border-app-border-strong bg-card px-2.5 py-1 text-[11.5px] font-medium text-app-text shadow-[0_8px_24px_rgba(0,0,0,0.32)]"
                    style={{ left: RAIL_WIDTH + 6, top: tooltip.top }}
                >
                    <span>{tooltip.label}</span>
                    {tooltip.hint && (
                        <span className="font-mono text-[10px] text-app-text-tertiary">
                            {tooltip.hint}
                        </span>
                    )}
                </div>,
                document.body
            )}

            {/* Frosted Glass Floating Projects Popover */}
            {projectsPopoverOpen && (
                <div
                    ref={popoverRef}
                    role="dialog"
                    aria-label="快速切换项目"
                    className="mac-glass-popover app-no-drag fixed top-[98px] z-[65] w-[288px] overflow-hidden p-3"
                    style={{ left: (showExpanded ? sidebarWidth : RAIL_WIDTH) + 8 }}
                >
                    <div className="flex items-center justify-between px-1 pb-2">
                        <div className="flex items-center gap-2">
                            <span className="text-[13px] font-semibold text-app-text">项目</span>
                            <span className="font-mono text-[11px] text-app-text-tertiary">{projects.length}</span>
                        </div>
                        <button
                            type="button"
                            title="直接导入新目录"
                            aria-label="直接导入新目录"
                            onClick={() => {
                                setProjectsPopoverOpen(false);
                                onQuickImport?.();
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-white/10 bg-white/[0.08] text-app-text transition-colors hover:bg-white/15"
                        >
                            <Plus className="h-3.5 w-3.5" />
                        </button>
                    </div>

                    <div className="mb-2">
                        <input
                            ref={searchInputRef}
                            type="text"
                            value={popoverQuery}
                            onChange={(e) => setPopoverQuery(e.target.value)}
                            placeholder="筛选项目名称…"
                            className="input-field h-7 text-[11.5px]"
                        />
                    </div>

                    <div className="max-h-[280px] space-y-1 overflow-y-auto">
                        {filteredProjects.length > 0 ? filteredProjects.map((project) => {
                            const isCurrent = project.id === currentProjectId;
                            return (
                                <button
                                    key={project.id}
                                    type="button"
                                    onClick={() => {
                                        setProjectsPopoverOpen(false);
                                        onSelectProject?.(project.id);
                                        if (overlayMode) onSetCollapsed?.(true);
                                    }}
                                    className={`group flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left transition-colors duration-[80ms] ${
                                        isCurrent
                                            ? 'bg-white/[0.12] text-app-text'
                                            : 'hover:bg-white/[0.07] text-app-text'
                                    }`}
                                >
                                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded-[7px] border border-white/10 bg-card-soft">
                                        {project.coverPreview ? (
                                            <img
                                                src={project.coverPreview}
                                                alt=""
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            <div className="flex h-full w-full items-center justify-center text-app-text-tertiary">
                                                <Folder className="h-4 w-4" />
                                            </div>
                                        )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-[12px] font-medium text-app-text">
                                            {project.name}
                                        </div>
                                        <div className="mt-0.5 truncate font-mono text-[10.5px] text-app-text-tertiary">
                                            {project.photoCount || 0} 张照片
                                            {project.result ? ` · 保留 ${project.result.selectedCount || 0}` : ''}
                                        </div>
                                    </div>
                                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-app-text-tertiary opacity-50 transition-opacity group-hover:opacity-100" />
                                </button>
                            );
                        }) : (
                            <div className="py-6 text-center text-xs text-app-text-tertiary">
                                暂无匹配项目
                            </div>
                        )}
                    </div>

                    <div className="mt-2 border-t border-white/[0.08] pt-2">
                        <button
                            type="button"
                            onClick={() => {
                                setProjectsPopoverOpen(false);
                                onNavigate('overview');
                            }}
                            className="flex w-full items-center justify-between rounded-[7px] px-2 py-1.5 text-[11.5px] text-app-text-secondary transition-colors hover:bg-white/[0.06] hover:text-app-text"
                        >
                            <span>查看全部项目</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
