import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PageToast from '../../shared/motion/PageToast';
import ShatterOverlay from '../../shared/motion/ShatterOverlay';
import { DUR_VIEW, EASE_ENTER, prefersReducedMotion, runInterruptibleAnimation } from '../../shared/motion/motion';
import { detectPlatform } from '../../shared/shortcuts/keybindings';
import {
    AlertTriangle,
    Aperture,
    ArrowDownUp,
    CheckCircle2,
    FolderOpen,
    FolderSearch,
    LayoutGrid,
    List,
    MoreHorizontal,
    Pencil,
    Plus,
    RefreshCw,
    Search,
    Trash2,
    Upload,
    X,
} from 'lucide-react';

function formatProjectDate(value) {
    if (!value) return '未设置';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function formatShortDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${month}/${day}`;
}

function formatProjectTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function getProjectCover(project) {
    return project.coverPreview || project.coverPhoto || null;
}

function getProjectTypeLabel(type) {
    const map = {
        wedding: '婚礼',
        portrait: '人像',
        landscape: '风景',
        commercial: '商业',
        other: '纪实',
    };
    return map[type] || '纪实';
}

function formatShortPath(rawPath = '') {
    if (!rawPath || rawPath.startsWith('/mock/')) return '尚未关联本地照片目录';
    const parts = rawPath.split(/[\\/]/).filter(Boolean);
    if (parts.length <= 3) return rawPath;
    return `…/${parts.slice(-3).join('/')}`;
}

function getProjectMetrics(project) {
    const result = project.result || {};
    const total = project.photoCount || 0;
    const keepCount = result.selectedCount || 0;
    const rejectCount = result.rejectedCount || 0;
    const reviewCount = result.reviewCount ?? Math.max(0, (project.processedCount || 0) - keepCount - rejectCount);
    const keepPct = total ? Math.min(100, (keepCount / total) * 100) : 0;
    const reviewPct = total ? Math.min(100 - keepPct, (reviewCount / total) * 100) : 0;
    const rejectPct = total ? Math.min(100 - keepPct - reviewPct, (rejectCount / total) * 100) : 0;
    const keepRate = total > 0 ? Math.round((keepCount / total) * 100) : null;
    return { total, keepCount, reviewCount, rejectCount, keepPct, reviewPct, rejectPct, keepRate };
}

function getQuickFilterCounts(projects) {
    return {
        all: projects.length,
        processing: projects.filter((project) => project.status === 'processing').length,
        completed: projects.filter((project) => project.status === 'completed').length,
        pending: projects.filter((project) => project.status !== 'completed' && project.status !== 'processing').length,
    };
}

function projectMatchesFilter(project, filterKey) {
    if (filterKey === 'processing') return project.status === 'processing';
    if (filterKey === 'completed') return project.status === 'completed';
    if (filterKey === 'pending') return project.status !== 'completed' && project.status !== 'processing';
    return true;
}

function compareProjects(left, right, sortMode) {
    const leftUpdated = new Date(left.updatedAt || left.importedAt || 0).getTime();
    const rightUpdated = new Date(right.updatedAt || right.importedAt || 0).getTime();
    const leftImported = new Date(left.importedAt || 0).getTime();
    const rightImported = new Date(right.importedAt || 0).getTime();

    if (sortMode === 'updated_asc') return leftUpdated - rightUpdated;
    if (sortMode === 'updated_desc') return rightUpdated - leftUpdated;
    if (sortMode === 'imported_desc') return rightImported - leftImported;
    if (sortMode === 'photo_desc') return (right.photoCount || 0) - (left.photoCount || 0);
    if (sortMode === 'status') {
        const weight = { processing: 0, not_started: 1, completed: 2 };
        return (weight[left.status] ?? 3) - (weight[right.status] ?? 3) || (rightUpdated - leftUpdated);
    }
    if (sortMode === 'name_asc') return left.name.localeCompare(right.name, 'zh-CN');
    return rightUpdated - leftUpdated;
}

function ProjectContextMenu({
    menuState,
    onClose,
    onOpen,
    onImport,
    onReveal,
    onEdit,
    onRequestDelete,
    isMac,
}) {
    const menuRef = useRef(null);

    useEffect(() => {
        if (!menuState) return;
        const onPointerDown = (event) => {
            if (menuRef.current && !menuRef.current.contains(event.target)) {
                onClose();
            }
        };
        const onKeyDown = (event) => {
            if (event.key === 'Escape') onClose();
        };
        const onDismiss = () => onClose();

        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('resize', onDismiss);
        window.addEventListener('blur', onDismiss);
        return () => {
            window.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('resize', onDismiss);
            window.removeEventListener('blur', onDismiss);
        };
    }, [menuState, onClose]);

    if (!menuState?.project) return null;

    const { project, x, y } = menuState;
    const isMock = !project.path || project.path.startsWith('/mock/');
    const directoryMissing = project.directoryExists === false;
    const menuWidth = 212;
    const menuHeight = 236;
    const clampedLeft = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 8));
    const clampedTop = Math.max(8, Math.min(y, window.innerHeight - menuHeight - 8));

    return (
        <div
            ref={menuRef}
            role="menu"
            aria-label={`${project.name} 操作菜单`}
            className="fixed z-[80] w-[212px] overflow-hidden rounded-[8px] border border-[color:var(--hairline-hover)] bg-card p-1 shadow-[0_18px_44px_rgba(0,0,0,0.62)] backdrop-blur-md"
            style={{ left: clampedLeft, top: clampedTop }}
            onClick={(event) => event.stopPropagation()}
        >
            <div
                className="truncate border-b border-[color:var(--hairline)] px-2.5 py-1.5 font-mono text-[10px] text-app-text-tertiary"
                title={project.path}
            >
                {formatShortPath(project.path)}
            </div>

            <div className="py-1">
                <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                        onClose();
                        onOpen(project.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-app-text transition-colors hover:bg-card-soft"
                >
                    <Aperture className="h-3.5 w-3.5 text-app-text-secondary" strokeWidth={1.7} />
                    <span>进入选片台</span>
                </button>

                <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                        onClose();
                        onImport(project.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-app-text transition-colors hover:bg-card-soft"
                >
                    {directoryMissing || isMock
                        ? <Upload className="h-3.5 w-3.5 text-app-text-secondary" strokeWidth={1.7} />
                        : <RefreshCw className="h-3.5 w-3.5 text-app-text-secondary" strokeWidth={1.7} />}
                    <span>{directoryMissing ? '重新关联目录' : isMock ? '导入本地目录' : '刷新目录'}</span>
                </button>

                <button
                    type="button"
                    role="menuitem"
                    disabled={isMock || directoryMissing}
                    onClick={() => {
                        onClose();
                        onReveal?.(project);
                    }}
                    className="flex w-full items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-app-text transition-colors hover:bg-card-soft disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <FolderSearch className="h-3.5 w-3.5 text-app-text-secondary" strokeWidth={1.7} />
                    <span>{isMac ? '在 Finder 中显示' : '在资源管理器中显示'}</span>
                </button>

                {onEdit && (
                    <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                            onClose();
                            onEdit(project);
                        }}
                        className="flex w-full items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-app-text transition-colors hover:bg-card-soft"
                    >
                        <Pencil className="h-3.5 w-3.5 text-app-text-secondary" strokeWidth={1.7} />
                        <span>编辑项目信息</span>
                    </button>
                )}
            </div>

            <div className="border-t border-[color:var(--hairline)] pt-1">
                <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                        onClose();
                        onRequestDelete(project.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-danger/90 transition-colors hover:bg-danger/15 hover:text-danger"
                >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>删除项目</span>
                </button>
            </div>
        </div>
    );
}

function ProjectCard({
    project,
    isMenuOpen,
    confirmDelete,
    onCancelDelete,
    onOpen,
    onImport,
    onDelete,
    onOpenMenu,
}) {
    const [coverFailed, setCoverFailed] = useState(false);
    const cardRef = useRef(null);
    const coverImgRef = useRef(null);
    const directoryMissing = project.directoryExists === false;
    const isMock = !project.path || project.path.startsWith('/mock/');
    const rawCover = getProjectCover(project);
    const hasCover = Boolean(rawCover && !coverFailed);
    const {
        total,
        keepCount,
        reviewCount,
        rejectCount,
        keepPct,
        reviewPct,
        rejectPct,
        keepRate,
    } = getProjectMetrics(project);

    const timestamp = project.lastOpenedAt || project.updatedAt || project.importedAt;
    const titleTooltip = isMock ? project.name : `${project.name}\n${project.path}`;

    const handleContextMenu = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onOpenMenu(project, event.clientX, event.clientY);
    };

    const handleMoreClick = (event) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        onOpenMenu(project, rect.right - 212, rect.bottom + 6, true);
    };

    return (
        <article
            ref={cardRef}
            data-project-card-id={project.id}
            onClick={() => onOpen(project.id)}
            onContextMenu={handleContextMenu}
            className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-[8px] border bg-card transition-colors duration-hover ease-enter ${
                isMenuOpen
                    ? 'border-[color:var(--hairline-hover)]'
                    : 'border-[color:var(--hairline)] hover:border-[color:var(--hairline-hover)]'
            }`}
        >
            {/* Clean edge-to-edge 3:2 lightbox cover (≥70% of card height, zero floating pills) */}
            <div className="relative aspect-[3/2] w-full overflow-hidden bg-stage-deep">
                {hasCover ? (
                    <img
                        ref={coverImgRef}
                        src={rawCover}
                        loading="lazy"
                        decoding="async"
                        alt=""
                        draggable={false}
                        onError={() => setCoverFailed(true)}
                        className="h-full w-full object-cover transition-transform duration-200 ease-enter will-change-transform group-hover:scale-[1.015]"
                    />
                ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 bg-stage-deep/90 px-4 text-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-[6px] border border-[color:var(--hairline)] bg-card text-app-text-tertiary">
                            {directoryMissing
                                ? <AlertTriangle className="h-4 w-4 text-warning" strokeWidth={1.6} />
                                : <FolderOpen className="h-4 w-4" strokeWidth={1.5} />}
                        </div>
                        {(isMock || directoryMissing) ? (
                            <button
                                type="button"
                                className="btn-secondary h-7 px-2.5 text-[11px]"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onImport(project.id);
                                }}
                            >
                                <Upload className="h-3 w-3" />
                                {directoryMissing ? '重新关联' : '导入目录'}
                            </button>
                        ) : (
                            <span className="text-[11px] text-app-text-tertiary">暂无封面预览</span>
                        )}
                    </div>
                )}

                {/* Hover-only ··· action button */}
                <button
                    type="button"
                    aria-label={`更多操作：${project.name}`}
                    title="更多操作"
                    onClick={handleMoreClick}
                    className={`absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-[6px] border border-white/10 bg-black/60 text-white/85 backdrop-blur-sm transition-opacity duration-hover hover:bg-black/80 hover:text-white focus-visible:opacity-100 ${
                        isMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
            </div>

            {/* Restrained 2-row metadata footer */}
            <div className="px-3.5 py-3">
                {/* Row 1: Title + muted type & tabular count */}
                <div className="flex items-baseline justify-between gap-2.5">
                    <h3
                        className="min-w-0 flex-1 truncate text-[14px] font-medium tracking-[-0.01em] text-app-text"
                        title={titleTooltip}
                    >
                        {project.name}
                    </h3>
                    <div className="flex shrink-0 items-center gap-1.5 text-[11.5px] tabular-nums text-app-text-secondary">
                        {project.status === 'processing' && (
                            <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" title="质检中" />
                        )}
                        {directoryMissing && (
                            <span className="text-[10.5px] text-warning">待关联 ·</span>
                        )}
                        <span>{getProjectTypeLabel(project.type)}</span>
                        <span className="opacity-45">·</span>
                        <span className="font-mono">{total} 张</span>
                    </div>
                </div>

                {/* Row 2: 2px desaturated telemetry bar + neutral numeric stats with 4px color dots */}
                <div className="mt-2.5 flex h-[2px] w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.06]">
                    <div className="bg-success/85" style={{ width: `${keepPct}%` }} />
                    <div className="bg-warning/85" style={{ width: `${reviewPct}%` }} />
                    <div className="bg-danger/85" style={{ width: `${rejectPct}%` }} />
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                    <div className="flex items-center gap-3 text-app-text-secondary">
                        <span className="inline-flex items-center gap-1.5" title={`保留 ${keepCount} 张`}>
                            <span className="h-1 w-1 rounded-full bg-success" />
                            <span>{keepCount}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5" title={`待定 ${reviewCount} 张`}>
                            <span className="h-1 w-1 rounded-full bg-warning" />
                            <span>{reviewCount}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5" title={`淘汰 ${rejectCount} 张`}>
                            <span className="h-1 w-1 rounded-full bg-danger" />
                            <span>{rejectCount}</span>
                        </span>
                    </div>
                    <span
                        className="shrink-0 text-[11px] text-app-text-tertiary"
                        title={`${keepRate != null ? `保留率 ${keepRate}% · ` : ''}${formatProjectTime(timestamp)}`}
                    >
                        {formatShortDate(timestamp)}
                    </span>
                </div>
            </div>

            {confirmDelete && (
                <div
                    className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-card/95 p-5 text-center backdrop-blur-sm"
                    onClick={(event) => event.stopPropagation()}
                >
                    <div className="text-xs font-semibold text-app-text">删除项目记录？</div>
                    <div className="mt-1 text-[11px] text-app-text-secondary">仅移除本地选片记录，原图文件保持不动</div>
                    <div className="mt-4 flex gap-2">
                        <button type="button" className="btn-secondary h-7 px-3 text-[11px]" onClick={onCancelDelete}>
                            取消
                        </button>
                        <button
                            type="button"
                            className="inline-flex h-7 items-center rounded-[5px] bg-danger px-3 text-[11px] font-semibold text-white transition-colors duration-hover hover:bg-danger/90"
                            onClick={(event) => {
                                onCancelDelete();
                                onDelete(project.id, {
                                    rect: cardRef.current?.getBoundingClientRect() || null,
                                    originX: event.clientX,
                                    originY: event.clientY,
                                    coverImg: coverImgRef.current,
                                });
                            }}
                        >
                            确认删除
                        </button>
                    </div>
                </div>
            )}
        </article>
    );
}

function ProjectListRow({
    project,
    isMenuOpen,
    confirmDelete,
    onCancelDelete,
    onOpen,
    onImport,
    onDelete,
    onOpenMenu,
}) {
    const [coverFailed, setCoverFailed] = useState(false);
    const directoryMissing = project.directoryExists === false;
    const isMock = !project.path || project.path.startsWith('/mock/');
    const rawCover = getProjectCover(project);
    const hasCover = Boolean(rawCover && !coverFailed);
    const {
        total,
        keepCount,
        reviewCount,
        rejectCount,
        keepPct,
        reviewPct,
        rejectPct,
        keepRate,
    } = getProjectMetrics(project);
    const timestamp = project.lastOpenedAt || project.updatedAt || project.importedAt;
    const titleTooltip = isMock ? project.name : `${project.name}\n${project.path}`;

    const handleContextMenu = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onOpenMenu(project, event.clientX, event.clientY);
    };

    const handleMoreClick = (event) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        onOpenMenu(project, rect.right - 212, rect.bottom + 6, true);
    };

    if (confirmDelete) {
        return (
            <div
                data-project-card-id={project.id}
                className="flex h-[54px] items-center justify-between gap-4 bg-card-soft/60 px-3.5"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="min-w-0 truncate text-xs text-app-text">
                    删除「<span className="font-medium">{project.name}</span>」？
                    <span className="ml-2 text-[11px] text-app-text-secondary">仅移除本地记录，原图不动</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <button type="button" className="btn-secondary h-7 px-2.5 text-[11px]" onClick={onCancelDelete}>
                        取消
                    </button>
                    <button
                        type="button"
                        className="inline-flex h-7 items-center rounded-[5px] bg-danger px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-danger/90"
                        onClick={() => {
                            onCancelDelete();
                            onDelete(project.id, null);
                        }}
                    >
                        确认删除
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div
            role="button"
            tabIndex={0}
            data-project-card-id={project.id}
            onClick={() => onOpen(project.id)}
            onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onOpen(project.id);
                }
            }}
            onContextMenu={handleContextMenu}
            className={`group flex h-[54px] cursor-pointer items-center gap-4 px-3.5 transition-colors duration-hover ${
                isMenuOpen ? 'bg-card-soft/65' : 'hover:bg-card-soft/45'
            }`}
        >
            {/* Thumbnail + Title */}
            <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="h-8 w-12 shrink-0 overflow-hidden rounded-[4px] border border-[color:var(--hairline)] bg-stage-deep">
                    {hasCover ? (
                        <img
                            src={rawCover}
                            loading="lazy"
                            decoding="async"
                            alt=""
                            draggable={false}
                            onError={() => setCoverFailed(true)}
                            className="h-full w-full object-cover"
                        />
                    ) : (
                        <div className="flex h-full w-full items-center justify-center text-app-text-tertiary">
                            <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </div>
                    )}
                </div>
                <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                        className="truncate text-[13px] font-medium text-app-text"
                        title={titleTooltip}
                    >
                        {project.name}
                    </span>
                    {project.status === 'processing' && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent animate-pulse" title="质检中" />
                    )}
                    {(isMock || directoryMissing) && (
                        <button
                            type="button"
                            className="btn-secondary h-6 px-2 text-[10.5px]"
                            onClick={(event) => {
                                event.stopPropagation();
                                onImport(project.id);
                            }}
                        >
                            {directoryMissing ? '重新关联' : '导入目录'}
                        </button>
                    )}
                </div>
            </div>

            {/* Category */}
            <div className="hidden w-14 shrink-0 text-[11.5px] text-app-text-secondary sm:block">
                {getProjectTypeLabel(project.type)}
            </div>

            {/* Progress bar + dot counts */}
            <div className="hidden w-[210px] shrink-0 items-center gap-3 md:flex">
                <div className="flex h-[2px] w-16 shrink-0 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.06]">
                    <div className="bg-success/85" style={{ width: `${keepPct}%` }} />
                    <div className="bg-warning/85" style={{ width: `${reviewPct}%` }} />
                    <div className="bg-danger/85" style={{ width: `${rejectPct}%` }} />
                </div>
                <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums text-app-text-secondary">
                    <span className="inline-flex items-center gap-1" title={`保留 ${keepCount}`}>
                        <span className="h-1 w-1 rounded-full bg-success" />
                        <span>{keepCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-1" title={`待定 ${reviewCount}`}>
                        <span className="h-1 w-1 rounded-full bg-warning" />
                        <span>{reviewCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-1" title={`淘汰 ${rejectCount}`}>
                        <span className="h-1 w-1 rounded-full bg-danger" />
                        <span>{rejectCount}</span>
                    </span>
                </div>
            </div>

            {/* Photo count */}
            <div className="w-16 shrink-0 text-right font-mono text-[11.5px] tabular-nums text-app-text-secondary">
                {total} 张
            </div>

            {/* Short Date */}
            <div
                className="w-14 shrink-0 text-right font-mono text-[11px] tabular-nums text-app-text-tertiary"
                title={`${keepRate != null ? `保留率 ${keepRate}% · ` : ''}${formatProjectTime(timestamp)}`}
            >
                {formatShortDate(timestamp)}
            </div>

            {/* Hover ··· menu trigger */}
            <div className="flex w-7 shrink-0 justify-end">
                <button
                    type="button"
                    aria-label={`更多操作：${project.name}`}
                    title="更多操作"
                    onClick={handleMoreClick}
                    className={`flex h-7 w-7 items-center justify-center rounded-[5px] text-app-text-secondary transition-opacity duration-hover hover:bg-card-soft hover:text-app-text focus-visible:opacity-100 ${
                        isMenuOpen ? 'opacity-100 bg-card-soft text-app-text' : 'opacity-0 group-hover:opacity-100'
                    }`}
                >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
            </div>
        </div>
    );
}

export default function ProjectOverviewPage({
    projects,
    defaultSort = 'updated_desc',
    onChangeSort,
    defaultViewMode = 'grid',
    onChangeViewMode,
    onCreateProject,
    onCreateProjectAndImport,
    onImportToProject,
    onOpenProject,
    onRevealProjectFolder,
    onDeleteProject,
    onUpdateProjectMeta,
    pageToast = null,
    onDismissToast,
}) {
    const [query, setQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [sortMode, setSortMode] = useState(defaultSort);
    const [viewMode, setViewMode] = useState(defaultViewMode === 'list' ? 'list' : 'grid');
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [createMode, setCreateMode] = useState('import');
    const [editingProject, setEditingProject] = useState(null);
    const [contextMenu, setContextMenu] = useState(null); // { project, x, y }
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const [draft, setDraft] = useState({
        name: '',
        type: 'wedding',
        date: new Date().toISOString().slice(0, 10),
    });
    const gridRef = useRef(null);
    const shatterRef = useRef(null);
    const pendingSiblingRectsRef = useRef(null);
    const siblingAnimsRef = useRef(new Map());
    const isMac = useMemo(() => detectPlatform() === 'mac', []);

    const handleDeleteWithShatter = (projectId, shatterMeta) => {
        if (shatterMeta?.rect) {
            shatterRef.current?.shatter(shatterMeta);
        }
        // Snapshot sibling card rects (First) before state removal for smooth 200ms FLIP glide
        if (!prefersReducedMotion() && gridRef.current) {
            const map = new Map();
            gridRef.current.querySelectorAll('[data-project-card-id]').forEach((el) => {
                const id = el.getAttribute('data-project-card-id');
                if (id && id !== projectId) map.set(id, el.getBoundingClientRect());
            });
            pendingSiblingRectsRef.current = map;
        }
        onDeleteProject(projectId);
    };

    useLayoutEffect(() => {
        const firstMap = pendingSiblingRectsRef.current;
        if (!firstMap || !gridRef.current) return;
        pendingSiblingRectsRef.current = null;
        if (prefersReducedMotion()) return;

        gridRef.current.querySelectorAll('[data-project-card-id]').forEach((el) => {
            const id = el.getAttribute('data-project-card-id');
            const first = firstMap.get(id);
            if (!first) return;
            const last = el.getBoundingClientRect();
            const dx = first.left - last.left;
            const dy = first.top - last.top;
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            const animRef = { current: siblingAnimsRef.current.get(id) || null };
            const anim = runInterruptibleAnimation(
                el,
                [
                    { transform: `translate3d(${dx}px, ${dy}px, 0)` },
                    { transform: 'translate3d(0, 0, 0)' },
                ],
                { duration: DUR_VIEW, easing: EASE_ENTER, willChange: 'transform' },
                animRef
            );
            if (anim) siblingAnimsRef.current.set(id, anim);
        });
    }, [projects]);

    useEffect(() => {
        setSortMode(defaultSort);
    }, [defaultSort]);

    useEffect(() => {
        setViewMode(defaultViewMode === 'list' ? 'list' : 'grid');
    }, [defaultViewMode]);

    const metrics = useMemo(() => {
        const totalProjects = projects.length;
        const totalPhotos = projects.reduce((sum, project) => sum + (project.photoCount || 0), 0);
        const completed = projects.filter((project) => project.status === 'completed').length;
        return { totalProjects, totalPhotos, completed };
    }, [projects]);

    const quickFilterCounts = useMemo(() => getQuickFilterCounts(projects), [projects]);

    // Hide empty status chips (0 items) to eliminate toolbar noise while keeping active selection accessible
    const visibleFilterTabs = useMemo(() => {
        const tabs = [
            ['all', '全部', quickFilterCounts.all],
            ['processing', '质检中', quickFilterCounts.processing],
            ['pending', '待筛选', quickFilterCounts.pending],
            ['completed', '已完成', quickFilterCounts.completed],
        ];
        return tabs.filter(([key, , count]) => key === 'all' || count > 0 || statusFilter === key);
    }, [quickFilterCounts, statusFilter]);

    const filteredProjects = useMemo(() => {
        const normalizedQuery = query.trim().toLowerCase();
        return [...projects]
            .filter((project) => projectMatchesFilter(project, statusFilter))
            .filter((project) => {
                if (!normalizedQuery) return true;
                const searchText = [
                    project.name,
                    project.path,
                    getProjectTypeLabel(project.type),
                    formatProjectDate(project.importedAt),
                ].join(' ').toLowerCase();
                return searchText.includes(normalizedQuery);
            })
            .sort((left, right) => compareProjects(left, right, sortMode));
    }, [projects, query, statusFilter, sortMode]);

    const openCreateDialog = (mode) => {
        setEditingProject(null);
        setCreateMode(mode);
        setDraft({
            name: '',
            type: 'wedding',
            date: new Date().toISOString().slice(0, 10),
        });
        setIsCreateOpen(true);
    };

    const openEditDialog = (project) => {
        setEditingProject(project);
        setDraft({
            name: project.name || '',
            type: project.type || 'other',
            date: (project.importedAt || new Date().toISOString()).slice(0, 10),
        });
        setIsCreateOpen(true);
    };

    const closeCreateDialog = () => {
        setIsCreateOpen(false);
        setEditingProject(null);
        setDraft({
            name: '',
            type: 'wedding',
            date: new Date().toISOString().slice(0, 10),
        });
    };

    const submitDraft = async () => {
        if (editingProject) {
            await onUpdateProjectMeta?.(editingProject.id, {
                name: draft.name.trim() || editingProject.name,
                type: draft.type,
            });
            closeCreateDialog();
            return;
        }
        if (createMode === 'import') {
            await onCreateProjectAndImport(draft);
        } else {
            onCreateProject(draft);
        }
        closeCreateDialog();
    };

    const handleOpenMenu = (project, x, y, toggle = false) => {
        setContextMenu((prev) => (toggle && prev?.project?.id === project.id ? null : { project, x, y }));
    };

    const handleChangeView = (nextMode) => {
        setViewMode(nextMode);
        onChangeViewMode?.(nextMode);
    };

    return (
        <div className="relative h-full overflow-hidden">
            <div
                className="page-shell"
                onScroll={() => {
                    if (contextMenu) setContextMenu(null);
                }}
            >
                {/* Compact desktop darkroom header (no landing-page slogan) */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[color:var(--hairline)] pb-4">
                    <div className="flex items-baseline gap-3.5">
                        <h1 className="page-title">项目库</h1>
                        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-app-text-tertiary">
                            <span>{metrics.totalProjects} 项目</span>
                            <span>·</span>
                            <span>{metrics.totalPhotos.toLocaleString()} 张照片</span>
                            {metrics.completed > 0 && (
                                <>
                                    <span>·</span>
                                    <span className="inline-flex items-center gap-1.5 text-app-text-secondary">
                                        <span className="h-1 w-1 rounded-full bg-success" />
                                        {metrics.completed} 已完成
                                    </span>
                                </>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <button type="button" className="btn-secondary" onClick={() => openCreateDialog('create')}>
                            <Plus className="h-3.5 w-3.5" />
                            新建空白项目
                        </button>
                        <button type="button" className="btn-primary" onClick={() => onImportToProject(null)}>
                            <FolderOpen className="h-3.5 w-3.5" />
                            直接导入目录
                        </button>
                    </div>
                </div>

                {/* Quiet filter + search + sort + grid/list toggle */}
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    {visibleFilterTabs.length > 1 && (
                        <div className="flex items-center rounded-[6px] border border-[color:var(--hairline)] bg-input p-0.5">
                            {visibleFilterTabs.map(([key, label, count]) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={statusFilter === key}
                                    onClick={() => setStatusFilter(key)}
                                    className={`inline-flex h-7 items-center gap-1.5 rounded-[4px] px-2.5 text-xs font-medium transition-colors ${
                                        statusFilter === key
                                            ? 'bg-card-soft text-app-text'
                                            : 'text-app-text-secondary hover:text-app-text'
                                    }`}
                                >
                                    <span>{label}</span>
                                    <span className="font-mono text-[10px] tabular-nums text-app-text-tertiary">{count}</span>
                                </button>
                            ))}
                        </div>
                    )}

                    <label className="relative ml-auto min-w-[200px] max-w-[280px] flex-1">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-app-text-tertiary" />
                        <input
                            className="input-field border-[color:var(--hairline)] pl-8"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            aria-label="搜索项目名或路径"
                            placeholder="搜索项目名或路径"
                        />
                    </label>

                    <label className="relative w-[144px]">
                        <ArrowDownUp className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-app-text-tertiary" />
                        <select
                            aria-label="项目排序"
                            className="input-field border-[color:var(--hairline)] pl-8"
                            value={sortMode}
                            onChange={(event) => {
                                const nextSort = event.target.value;
                                setSortMode(nextSort);
                                onChangeSort?.(nextSort);
                            }}
                        >
                            <option value="updated_desc">最近更新</option>
                            <option value="imported_desc">最近导入</option>
                            <option value="photo_desc">照片最多</option>
                            <option value="status">按状态</option>
                            <option value="name_asc">按名称</option>
                        </select>
                    </label>

                    {/* Grid / Compact List view switch */}
                    <div
                        role="group"
                        aria-label="视图模式"
                        className="flex h-8 items-center rounded-[6px] border border-[color:var(--hairline)] bg-input p-0.5"
                    >
                        <button
                            type="button"
                            aria-label="网格视图"
                            aria-pressed={viewMode === 'grid'}
                            title="网格视图"
                            onClick={() => handleChangeView('grid')}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-[4px] transition-colors ${
                                viewMode === 'grid'
                                    ? 'bg-card-soft text-app-text'
                                    : 'text-app-text-tertiary hover:text-app-text'
                            }`}
                        >
                            <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.7} />
                        </button>
                        <button
                            type="button"
                            aria-label="紧凑列表视图"
                            aria-pressed={viewMode === 'list'}
                            title="紧凑列表视图"
                            onClick={() => handleChangeView('list')}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-[4px] transition-colors ${
                                viewMode === 'list'
                                    ? 'bg-card-soft text-app-text'
                                    : 'text-app-text-tertiary hover:text-app-text'
                            }`}
                        >
                            <List className="h-3.5 w-3.5" strokeWidth={1.7} />
                        </button>
                    </div>
                </div>

                {/* Project lightbox grid / compact list / empty state */}
                {projects.length === 0 ? (
                    <div className="empty-state relative mt-8 border-[color:var(--hairline)]">
                        <span className="absolute left-3 top-3 h-3 w-3 border-l border-t border-accent/50" />
                        <span className="absolute right-3 top-3 h-3 w-3 border-r border-t border-accent/50" />
                        <span className="absolute bottom-3 left-3 h-3 w-3 border-b border-l border-accent/50" />
                        <span className="absolute bottom-3 right-3 h-3 w-3 border-b border-r border-accent/50" />
                        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[6px] border border-[color:var(--hairline)] bg-input text-accent">
                            <FolderOpen className="h-5 w-5" strokeWidth={1.5} />
                        </div>
                        <div className="empty-state-title mt-4">拖入照片文件夹，开始本机选片</div>
                        <div className="empty-state-copy">支持 CR3 / ARW / NEF / RAF / DNG 与 JPG / PNG · 全程离线分析，原图保持不变</div>
                        <div className="mt-6 flex items-center justify-center gap-2.5">
                            <button type="button" className="btn-primary" onClick={() => onImportToProject(null)}>
                                <Upload className="h-3.5 w-3.5" />
                                选择照片文件夹
                            </button>
                            <button type="button" className="btn-secondary" onClick={() => openCreateDialog('create')}>
                                <Plus className="h-3.5 w-3.5" />
                                新建项目
                            </button>
                        </div>
                    </div>
                ) : filteredProjects.length === 0 ? (
                    <div className="empty-state mt-6 border-[color:var(--hairline)]">
                        <div className="empty-state-title">没有匹配的项目</div>
                        <div className="empty-state-copy">调整搜索词或状态筛选条件</div>
                        <button
                            type="button"
                            className="btn-secondary mt-4"
                            onClick={() => {
                                setQuery('');
                                setStatusFilter('all');
                            }}
                        >
                            重置筛选
                        </button>
                    </div>
                ) : viewMode === 'grid' ? (
                    <div
                        ref={gridRef}
                        className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4"
                    >
                        {filteredProjects.map((project) => (
                            <ProjectCard
                                key={project.id}
                                project={project}
                                isMenuOpen={contextMenu?.project?.id === project.id}
                                confirmDelete={confirmDeleteId === project.id}
                                onCancelDelete={() => setConfirmDeleteId(null)}
                                onOpen={(projectId) => onOpenProject(projectId, true, null)}
                                onImport={onImportToProject}
                                onDelete={handleDeleteWithShatter}
                                onOpenMenu={handleOpenMenu}
                            />
                        ))}
                    </div>
                ) : (
                    <div
                        ref={gridRef}
                        className="mt-5 overflow-hidden rounded-[8px] border border-[color:var(--hairline)] bg-card"
                    >
                        <div className="flex items-center gap-4 border-b border-[color:var(--hairline)] bg-input/70 px-3.5 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-app-text-tertiary">
                            <div className="min-w-0 flex-1">项目</div>
                            <div className="hidden w-14 shrink-0 sm:block">分类</div>
                            <div className="hidden w-[210px] shrink-0 md:block">筛选统计</div>
                            <div className="w-16 shrink-0 text-right">张数</div>
                            <div className="w-14 shrink-0 text-right">更新</div>
                            <div className="w-7 shrink-0" />
                        </div>
                        <div className="divide-y divide-[color:var(--hairline)]">
                            {filteredProjects.map((project) => (
                                <ProjectListRow
                                    key={project.id}
                                    project={project}
                                    isMenuOpen={contextMenu?.project?.id === project.id}
                                    confirmDelete={confirmDeleteId === project.id}
                                    onCancelDelete={() => setConfirmDeleteId(null)}
                                    onOpen={(projectId) => onOpenProject(projectId, true, null)}
                                    onImport={onImportToProject}
                                    onDelete={handleDeleteWithShatter}
                                    onOpenMenu={handleOpenMenu}
                                />
                            ))}
                        </div>
                    </div>
                )}

                {/* Create / Edit modal */}
                {isCreateOpen && (
                    <dialog
                        aria-label={editingProject ? '编辑项目' : '新建项目'}
                        ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
                        onCancel={closeCreateDialog}
                        className="m-auto w-full max-w-md bg-transparent text-app-text backdrop:bg-black/75"
                    >
                        <div className="w-full max-w-md rounded-[8px] border border-[color:var(--hairline-hover)] bg-card p-5 shadow-2xl">
                            <div className="flex items-start justify-between">
                                <div>
                                    <div className="text-[15px] font-semibold text-app-text">
                                        {editingProject ? '编辑项目信息' : createMode === 'import' ? '新建并导入项目' : '新建项目'}
                                    </div>
                                    <div className="mt-0.5 text-xs text-app-text-secondary">
                                        {editingProject ? '仅更新本地项目名称与题材标签，不改动磁盘文件夹' : '填写项目名称与拍摄题材，原图仅在本地读取'}
                                    </div>
                                </div>
                                <button type="button" className="icon-button" aria-label="关闭" onClick={closeCreateDialog}>
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            </div>

                            <div className="mt-4 space-y-3">
                                <div>
                                    <label className="field-label">项目名称</label>
                                    <input
                                        className="input-field"
                                        autoFocus
                                        aria-label="项目名称"
                                        onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) submitDraft(); }}
                                        value={draft.name}
                                        onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
                                        placeholder="例如：2026-12 婚礼跟拍"
                                    />
                                </div>
                                <div className={`grid gap-3 ${editingProject ? 'grid-cols-1' : 'grid-cols-2'}`}>
                                    <div>
                                        <label className="field-label">拍摄类型</label>
                                        <select
                                            className="input-field"
                                            value={draft.type}
                                            onChange={(event) => setDraft((prev) => ({ ...prev, type: event.target.value }))}
                                        >
                                            <option value="wedding">婚礼</option>
                                            <option value="portrait">人像</option>
                                            <option value="landscape">风景</option>
                                            <option value="commercial">商业</option>
                                            <option value="other">其他</option>
                                        </select>
                                    </div>
                                    {!editingProject && (
                                        <div>
                                            <label className="field-label">拍摄日期</label>
                                            <input
                                                className="input-field font-mono"
                                                type="date"
                                                value={draft.date}
                                                onChange={(event) => setDraft((prev) => ({ ...prev, date: event.target.value }))}
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="mt-5 flex justify-end gap-2 border-t border-[color:var(--hairline)] pt-4">
                                <button type="button" className="btn-secondary" onClick={closeCreateDialog}>
                                    取消
                                </button>
                                <button type="button" className="btn-primary" onClick={submitDraft}>
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    {editingProject ? '保存更改' : createMode === 'import' ? '下一步：选择目录' : '创建项目'}
                                </button>
                            </div>
                        </div>
                    </dialog>
                )}
            </div>

            <ProjectContextMenu
                menuState={contextMenu}
                onClose={() => setContextMenu(null)}
                onOpen={(projectId) => onOpenProject(projectId, true, null)}
                onImport={onImportToProject}
                onReveal={onRevealProjectFolder}
                onEdit={onUpdateProjectMeta ? openEditDialog : null}
                onRequestDelete={(projectId) => setConfirmDeleteId(projectId)}
                isMac={isMac}
            />
            <ShatterOverlay ref={shatterRef} />
            <PageToast toast={pageToast} onDismiss={onDismissToast} />
        </div>
    );
}
